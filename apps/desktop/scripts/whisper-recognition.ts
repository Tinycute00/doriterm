#!/usr/bin/env bun
/**
 * Dictates 24 Korean recordings (FLEURS test set, CC BY 4.0) to a built speech-whisper at the speed they were spoken:
 * `bun scripts/whisper-recognition.ts <speech-whisper> <download dir>`. Prints one line per recording, then the share
 * of wrong characters, how long after the speech its last words appear, the model's load time and the peak memory.
 * Fails above 12% wrong characters or on any event the app would not accept (#749).
 */
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

interface Download {
  readonly url: string;
  readonly sha256: string;
}

const FLEURS =
  "https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ko_kr";
const MODEL: Download = {
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
  sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
};
const DETECTOR: Download = {
  url: "https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v5.1.2.bin",
  sha256: "29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf",
};
const RECORDINGS: Download = {
  url: `${FLEURS}/audio/test.tar.gz`,
  sha256: "3489e529f2aad18d3357b746c5f955941d258b79dc60d8a102d5bced2a223184",
};
const TEXTS: Download = {
  url: `${FLEURS}/test.tsv`,
  sha256: "cf2f7c8765f6203e3c46ef620d5e936d3f331b6e8865455557777dd1347517f5",
};
const COUNT = 24;
const MOST_WRONG = 0.12;

async function download({ url, sha256 }: Download, dir: string): Promise<string> {
  const path = join(dir, new URL(url).pathname.split("/").at(-1) ?? "file");
  const matches = async (): Promise<boolean> => {
    const hash = new Bun.CryptoHasher("sha256");
    for await (const part of Bun.file(path).stream()) hash.update(part);
    return hash.digest("hex") === sha256;
  };
  if (existsSync(path) && (await matches())) return path;
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  await Bun.write(path, response);
  if (!(await matches())) throw new Error(`${url}: not the pinned file`);
  return path;
}

/** The letters and digits only: spacing and punctuation are not what a wrong character means. */
const characters = (text: string): string[] => [
  ...text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, ""),
];

function distance(from: readonly string[], to: readonly string[]): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  from.forEach((letter, row) => {
    const current = [row + 1];
    to.forEach((other, column) => {
      const replaced = (previous[column] ?? 0) + (letter === other ? 0 : 1);
      current.push(Math.min(replaced, (previous[column + 1] ?? 0) + 1, (current[column] ?? 0) + 1));
    });
    previous = current;
  });
  return previous.at(-1) ?? 0;
}

interface Dictation {
  readonly text: string;
  readonly loadMs: number;
  readonly lastWordsMs: number;
  readonly phrases: string;
  readonly peakMb: number;
}

async function dictate(program: string, model: string, detector: string, recording: string): Promise<Dictation> {
  const child = Bun.spawn(
    [program, "--model", model, "--vad", detector, "--lang", "ko", "--threads", "4", "--wav", recording],
    { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
  );
  const [out, log, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const events = out
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line) as { kind: string; text?: string; final?: boolean; code?: string });
  const kinds = events.map((event) => event.kind);
  const last = events.at(-2);
  if (code !== 0 || kinds[0] !== "start" || kinds.at(-1) !== "end" || last?.kind !== "result" || !last.final)
    throw new Error(`${recording}: exit ${code}, events ${kinds.join(" ")} ${last?.code ?? ""}\n${log.slice(-2000)}`);
  const all = (name: string): number[] =>
    [...log.matchAll(new RegExp(`${name}=(\\d+)`, "g"))].map((match) => Number(match[1]));
  return {
    text: last.text ?? "",
    loadMs: all("load_ms")[0] ?? 0,
    lastWordsMs: all("text_after_speech_ms").at(-1) ?? 0,
    phrases: all("phrase_ms")
      .map((ms, index) => `${(ms / 1000).toFixed(1)}s in ${all("decode_ms")[index]}ms`)
      .join(", "),
    peakMb: all("peak_mb")[0] ?? 0,
  };
}

const [program, into] = process.argv.slice(2);
if (!program || !into) {
  console.error("usage: bun scripts/whisper-recognition.ts <speech-whisper> <download dir>");
  process.exit(2);
}
const dir = resolve(into);
await mkdir(dir, { recursive: true });
const [model, detector, recordings, texts] = await Promise.all(
  [MODEL, DETECTOR, RECORDINGS, TEXTS].map((file) => download(file, dir)),
);
if (!model || !detector || !recordings || !texts) throw new Error("a download is missing");
// In its own directory and by name: a tar on Windows can read "D:" as a host name.
const unpack = Bun.spawn(["tar", "-xzf", "test.tar.gz"], { cwd: dir, stdout: "inherit", stderr: "inherit" });
if ((await unpack.exited) !== 0) throw new Error("tar failed");
const held = new Set(await readdir(join(dir, "test")));
const rows = (await Bun.file(texts).text())
  .split("\n")
  .map((line) => line.split("\t"))
  // Whisper writes a number in digits where the text spells it out, which is not a wrong character.
  .filter(([, name, text]) => name && text && held.has(name) && !/[0-9a-z]/i.test(text));
const every = Math.floor(rows.length / COUNT);
let wrong = 0;
let total = 0;
const chosen = rows.filter((_, index) => index % every === 0).slice(0, COUNT);
// One at a time, as a person dictates: the times count.
const results = await Array.fromAsync(chosen, async ([, name = "", text = ""]) => {
  const result = await dictate(resolve(program), model, detector, join(dir, "test", name));
  const expected = characters(text);
  const errors = distance(expected, characters(result.text));
  wrong += errors;
  total += expected.length;
  console.log(
    `${name}: ${errors}/${expected.length} wrong, last words ${result.lastWordsMs} ms after speech; ${result.phrases}`,
  );
  return result;
});
const spread = (values: number[]): string => {
  const sorted = values.toSorted((a, b) => a - b);
  return `median ${sorted[sorted.length >> 1]}, worst ${sorted.at(-1)}`;
};
const share = wrong / total;
console.log(`recordings: ${results.length}`);
console.log(`wrong characters: ${(share * 100).toFixed(2)}% (${wrong} of ${total})`);
console.log(`last words after speech, ms: ${spread(results.map((result) => result.lastWordsMs))}`);
console.log(`model load, ms: ${spread(results.map((result) => result.loadMs))}`);
console.log(`peak memory, MB: ${spread(results.map((result) => result.peakMb))}`);
if (results.length !== COUNT || share > MOST_WRONG) process.exit(1);

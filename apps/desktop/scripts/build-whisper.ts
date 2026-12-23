import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { runWithVisualStudio } from "./visual-studio.ts";

/** whisper.cpp v1.9.6 (MIT), as GitHub packs that commit. */
const COMMIT = "96ec4d9823e9d0211944172da35f9f29134af990";
const ARCHIVE_SHA256 = "4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7";

const UNSUPPORTED = '            message(FATAL_ERROR "Unsupported ARM target OS: ${CMAKE_SYSTEM_NAME}")';
/** Instruction sets Windows arm64 PCs have; ggml's own Windows feature check picks one when the program starts. */
const WINDOWS_ARM = [
  "            ggml_add_cpu_backend_variant(armv8.0_1)",
  "            ggml_add_cpu_backend_variant(armv8.2_1 DOTPROD)",
  "            ggml_add_cpu_backend_variant(armv8.2_2 DOTPROD FP16_VECTOR_ARITHMETIC)",
  "            ggml_add_cpu_backend_variant(armv8.6_1 DOTPROD FP16_VECTOR_ARITHMETIC MATMUL_INT8)",
].join("\n");

/** ggml lists the arm64 CPU backends it builds per system and has no list for Windows: this puts one in its place. */
export function withWindowsArm(cmake: string): string {
  const parts = cmake.split(UNSUPPORTED);
  if (parts.length !== 2) throw new Error("ggml's list of arm64 CPU backends moved; update WINDOWS_ARM's place in it");
  return parts.join(WINDOWS_ARM);
}

const COMPUTE = `            fn_set_n_threads(backend, n_threads);
        }
    }
`;
/** One set of threads for all the work of the thread that asks for it; it ends with the program. */
const LASTING_THREADS = `            fn_set_n_threads(backend, n_threads);
        }
        if (n_threads > 1 && dev && ggml_backend_dev_type(dev) == GGML_BACKEND_DEVICE_TYPE_CPU) {
            using new_t = ggml_threadpool * (*)(ggml_threadpool_params *);
            using set_t = void (*)(ggml_backend_t, ggml_threadpool *);
            static thread_local ggml_threadpool * pool = nullptr;
            if (!pool) {
                ggml_threadpool_params params = ggml_threadpool_params_default(n_threads);
                pool = ((new_t) ggml_backend_reg_get_proc_address(reg, "ggml_threadpool_new"))(&params);
            }
            ((set_t) ggml_backend_reg_get_proc_address(reg, "ggml_backend_cpu_set_threadpool"))(backend, pool);
        }
    }
`;

/**
 * whisper.cpp starts new threads for every word it writes and offers no way to keep them. On a busy PC they wait for a
 * core each time: with 2 of 4 arm64 cores taken, 36 of 48 recordings had their words within 2 s, and all 48 this way.
 */
export function withLastingThreads(whisper: string): string {
  const parts = whisper.split(COMPUTE);
  if (parts.length !== 2)
    throw new Error("whisper.cpp starts its threads elsewhere; update LASTING_THREADS' place in it");
  return parts.join(LASTING_THREADS);
}

/**
 * What configures the build: MSVC on x64, whose headers refuse a clang older than they expect, and clang on arm64, where
 * ggml has no portable build with MSVC.
 */
export function configureArguments(paths: { project: string; source: string; build: string }, arch: string): string[] {
  const [c, cxx] = arch === "arm64" ? ["clang", "clang++"] : ["cl", "cl"];
  const target = "aarch64-pc-windows-msvc";
  return [
    "-S",
    paths.project,
    "-B",
    paths.build,
    "-G",
    "Ninja",
    "-DCMAKE_BUILD_TYPE=Release",
    // CMake reads a backslash in a path as an escape
    `-DWHISPER_SOURCE=${paths.source.replaceAll("\\", "/")}`,
    `-DCMAKE_C_COMPILER=${c}`,
    `-DCMAKE_CXX_COMPILER=${cxx}`,
    ...(arch === "arm64" ? [`-DCMAKE_C_COMPILER_TARGET=${target}`, `-DCMAKE_CXX_COMPILER_TARGET=${target}`] : []),
  ];
}

async function fetchSource(into: string): Promise<string> {
  const source = join(into, `whisper.cpp-${COMMIT}`);
  await rm(source, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  const response = await fetch(`https://github.com/ggml-org/whisper.cpp/archive/${COMMIT}.tar.gz`, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`whisper.cpp source: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  if (sha256 !== ARCHIVE_SHA256) throw new Error(`whisper.cpp source: SHA-256 is ${sha256}`);
  const archive = join(into, "whisper.tar.gz");
  await Bun.write(archive, bytes);
  // Windows' own tar: the one Git for Windows puts first on PATH reads "D:" as a host name.
  const tar = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe");
  const unpack = Bun.spawn([tar, "-xzf", archive, "-C", into], { stdout: "inherit", stderr: "inherit" });
  if ((await unpack.exited) !== 0) throw new Error("whisper.cpp source: tar failed");
  const change = async (file: string, edit: (text: string) => string): Promise<void> => {
    const path = join(source, file);
    await Bun.write(path, edit((await Bun.file(path).text()).replaceAll("\r\n", "\n")));
  };
  await change("ggml/src/CMakeLists.txt", withWindowsArm);
  await change("src/whisper.cpp", withLastingThreads);
  return source;
}

/**
 * Builds speech-whisper.exe (native/speech/whisper, #749) and the libraries it loads into dist/native, for the CPU this
 * runs on, with the CMake and Ninja that come with the Windows CI images and with Visual Studio's C++ workload; arm64
 * also needs clang.
 */
export async function buildWhisper(root: string): Promise<boolean> {
  const outdir = join(root, "dist", "native");
  const work = join(outdir, "whisper");
  const build = join(work, "build");
  const project = join(root, "native", "speech", "whisper");
  const source = await fetchSource(work);
  const built = await runWithVisualStudio(root, work, [
    ["cmake", ...configureArguments({ project, source, build }, process.arch)],
    ["cmake", "--build", build, "--parallel", String(availableParallelism()), "--target", "speech-whisper"],
  ]);
  if (!built) return false;
  const files = (await readdir(join(build, "bin"))).filter((name) => /\.(exe|dll)$/.test(name));
  await Promise.all(files.map((name) => copyFile(join(build, "bin", name), join(outdir, name))));
  await copyFile(join(project, "speech-whisper-licenses.txt"), join(outdir, "speech-whisper-licenses.txt"));
  console.log(`built dist/native/speech-whisper.exe (${process.arch}) with ${files.length - 1} libraries`);
  return true;
}

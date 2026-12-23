import { CloseCode } from "@doriface/crypto";
import { isHostOffline } from "./host-failure.ts";

/** A live link that stays up this long has proved itself: a drop after it starts the redial ladder at its shortest step. */
export const STABLE_CONNECTION_MS = 10_000;
/**
 * How long a session must keep being served before a host counts as answering again. Longer than the relay's pending
 * timeout (10 s): a host that holds its uplink but never answers (doriterm#4095) opens a session that the relay then
 * closes at that timeout, so "it opened" or "it stayed up 10 s" proves nothing about such a host.
 */
export const SERVING_PROOF_MS = 30_000;

/** The relay's reason when a host holds its uplink but sent nothing for a session within the pending timeout. */
const HOST_SILENT_REASON = "no host data in time";

/** A relay close for a host that holds its uplink but does not answer its sessions (4408 "no host data in time"). */
export function isHostSilent(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (
    "code" in error &&
    error.code === CloseCode.IdleTimeout &&
    "reason" in error &&
    error.reason === HOST_SILENT_REASON
  )
    return true;
  return "cause" in error && error.cause !== undefined ? isHostSilent(error.cause) : false;
}

/** Whether the host cannot be reached for a session right now: offline at the relay, or holding its uplink silently. */
export function isHostUnreachable(error: unknown): boolean {
  return isHostOffline(error) || isHostSilent(error);
}

/**
 * The redial facts a connection store keeps between attempts: how many failures in a row said the host is unreachable,
 * and whether the live link proved itself. A session the host keeps serving for {@link SERVING_PROOF_MS} ends the streak;
 * a session that opens and is then closed unreachable keeps it, so its redials stay on one socket and climb the offline
 * ladder instead of starting over at best-of-3 every time.
 */
export class RedialStreak {
  #stable = false;
  #unreachable = 0;
  #stableTimer: ReturnType<typeof setTimeout> | undefined;
  #servingTimer: ReturnType<typeof setTimeout> | undefined;

  /** Unreachable failures in a row, this one included once {@link failed} counted it; it walks the offline ladders. */
  get streak(): number {
    return this.#unreachable;
  }

  /** Retries go out on one socket while the host keeps being unreachable. */
  get singleSocket(): boolean {
    return this.#unreachable > 0;
  }

  /** A link opened: it becomes stable after {@link STABLE_CONNECTION_MS} and proves the host after {@link SERVING_PROOF_MS}. */
  opened(): void {
    this.#clearTimers();
    this.#stableTimer = setTimeout(() => {
      this.#stable = true;
    }, STABLE_CONNECTION_MS);
    this.#servingTimer = setTimeout(() => {
      this.#unreachable = 0;
    }, SERVING_PROOF_MS);
  }

  /** A live link dropped: whether the next attempt starts the ladder over (a stable link that the host did not abandon). */
  dropped(error: Error): boolean {
    const restart = this.#stable && !isHostUnreachable(error);
    this.#clearTimers();
    return restart;
  }

  /** An attempt or a link failed with `error`: counts the unreachable streak, which any other failure ends. */
  failed(error: Error): boolean {
    this.#clearTimers();
    const unreachable = isHostUnreachable(error);
    this.#unreachable = unreachable ? this.#unreachable + 1 : 0;
    return unreachable;
  }

  /** Something says the host may be back (the person chose it, came back to the page, the network returned): start over. */
  startOver(): void {
    this.#unreachable = 0;
  }

  reset(): void {
    this.#clearTimers();
    this.#unreachable = 0;
  }

  #clearTimers(): void {
    clearTimeout(this.#stableTimer);
    clearTimeout(this.#servingTimer);
    this.#stable = false;
  }
}

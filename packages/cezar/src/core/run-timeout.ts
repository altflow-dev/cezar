/**
 * The one kill switch every agent runner arms around a non-interactive run.
 *
 * It used to be a pure wall clock: 30 minutes from spawn, whatever the agent was
 * doing. That killed long implement steps that were working the whole time
 * (`claude CLI timed out after 30m and was killed` on a live run). What the wall
 * clock was load-bearing FOR was two guarantees — a hung CLI eventually dies, and
 * a run eventually frees its `maxParallel` slot — and both are kept here:
 *
 * - `limitMs` is now an INACTIVITY window. A runner calls `touch()` on every frame
 *   its backend emits (a stream line, an SSE event, a JSON-RPC message), so a CLI
 *   that has gone silent still dies `limitMs` after its last word.
 * - `MAX_RUN_WALL_CLOCK_MS` is an absolute ceiling for a run that never goes quiet
 *   (a loop that keeps talking). It is never shorter than the inactivity window.
 *
 * `limitMs <= 0` disables both (interactive sessions pass `timeoutMs: 0`).
 */

/** Default inactivity window for a single run before the runner kills it. */
export const DEFAULT_RUN_TIMEOUT_MS = 30 * 60_000;

/** Absolute backstop for a run whose timeout is enabled. */
export const MAX_RUN_WALL_CLOCK_MS = 4 * 60 * 60_000;

export type RunTimeoutKind = 'idle' | 'wall-clock';

export interface RunTimeout {
  /** Proof of life — re-arms the inactivity window. A no-op once fired or cleared. */
  touch(): void;
  /** Disarm both timers (the run settled on its own). */
  clear(): void;
  /** Which limit fired, or `null` while none has. */
  readonly fired: RunTimeoutKind | null;
}

/**
 * Arm the run timeout. `onTimeout` runs at most once — the runner's own teardown
 * (interrupt, destroy stdout, SIGKILL escalation) stays in the runner.
 */
export function startRunTimeout(limitMs: number, onTimeout: (kind: RunTimeoutKind) => void): RunTimeout {
  let fired: RunTimeoutKind | null = null;
  let cleared = false;
  let idle: NodeJS.Timeout | undefined;
  let wallClock: NodeJS.Timeout | undefined;
  const enabled = limitMs > 0;

  const clear = (): void => {
    cleared = true;
    if (idle) clearTimeout(idle);
    if (wallClock) clearTimeout(wallClock);
    idle = undefined;
    wallClock = undefined;
  };
  const fire = (kind: RunTimeoutKind): void => {
    if (fired || cleared) return;
    fired = kind;
    clear();
    onTimeout(kind);
  };
  const touch = (): void => {
    if (!enabled || fired || cleared) return;
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => fire('idle'), limitMs);
    idle.unref?.();
  };

  if (enabled) {
    touch();
    wallClock = setTimeout(() => fire('wall-clock'), Math.max(limitMs, MAX_RUN_WALL_CLOCK_MS));
    wallClock.unref?.();
  }

  return {
    touch,
    clear,
    get fired() {
      return fired;
    },
  };
}

/** The user-facing error line for a fired timeout, e.g. `claude CLI produced no output for 30m and was killed`. */
export function runTimeoutMessage(label: string, kind: RunTimeoutKind, limitMs: number): string {
  const minutes = (ms: number): number => Math.round((ms / 60_000) * 10) / 10;
  return kind === 'idle'
    ? `${label} produced no output for ${minutes(limitMs)}m and was killed`
    : `${label} hit the ${minutes(Math.max(limitMs, MAX_RUN_WALL_CLOCK_MS))}m run limit and was killed`;
}

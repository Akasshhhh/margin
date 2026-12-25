export const WAKE_HEADLINE = "Waking the demo server…";
export const WAKE_DETAIL =
  "This can take up to ~60 seconds on the free host. Your request will continue automatically.";

type WakeSnapshot = { waking: boolean };

const HEALTH_PATH = "/api/health";
const HEALTH_TIMEOUT_MS = 5_000;
const WAKE_BUDGET_MS = 90_000;
const SLOW_REQUEST_MS = 2_000;
const INITIAL_RETRY_MS = 1_000;
const MAX_RETRY_MS = 5_000;

let snapshot: WakeSnapshot = { waking: false };
const listeners = new Set<() => void>();
let recovery: Promise<boolean> | null = null;

function setWaking(waking: boolean): void {
  if (snapshot.waking === waking) return;
  snapshot = { waking };
  for (const listener of listeners) listener();
}

export function subscribeWake(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWakeSnapshot(): WakeSnapshot {
  return snapshot;
}

export function markAwake(): void {
  setWaking(false);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function pingHealth(timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(HEALTH_PATH, { cache: "no-store", signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Poll /api/health with bounded backoff until the server responds or the
 * budget runs out. Concurrent callers share one loop.
 */
export function ensureAwake(): Promise<boolean> {
  if (recovery) return recovery;
  setWaking(true);
  recovery = (async () => {
    const deadline = Date.now() + WAKE_BUDGET_MS;
    let delay = INITIAL_RETRY_MS;
    while (Date.now() < deadline) {
      const remaining = Math.max(1, deadline - Date.now());
      if (await pingHealth(Math.min(HEALTH_TIMEOUT_MS, remaining))) return true;
      const left = deadline - Date.now();
      if (left <= 0) break;
      await sleep(Math.min(delay, left));
      delay = Math.min(Math.round(delay * 1.5), MAX_RETRY_MS);
    }
    return false;
  })().finally(() => {
    recovery = null;
    setWaking(false);
  });
  return recovery;
}

/**
 * A request slower than a couple of seconds might be waiting on a sleeping
 * host. Probe health in parallel: a busy server answers instantly and shows
 * nothing; an unreachable one starts the wake loop and shows the banner while
 * the original request keeps waiting for its normal timeout.
 */
export function watchSlowRequest(isSettled: () => boolean): () => void {
  const timer = setTimeout(() => {
    if (isSettled()) return;
    void pingHealth().then((healthy) => {
      if (!isSettled() && !healthy && !recovery) void ensureAwake();
    });
  }, SLOW_REQUEST_MS);
  return () => clearTimeout(timer);
}

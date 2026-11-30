import config from '../config/index.js';

const { sweepIntervalMs } = config.handover;

const scheduled = new Map();

/** Server-owned deadline. Deadlines are persisted, so a restart-safe sweep
 * can recreate them; this timer only makes the usual path prompt. */
export function scheduleExpiry(kind, id, date, callback) {
  const key = `${kind}:${id}`;
  const previous = scheduled.get(key);
  if (previous) clearTimeout(previous);

  const delay = Math.max(0, new Date(date).getTime() - Date.now());
  const timer = setTimeout(() => {
    scheduled.delete(key);
    Promise.resolve(callback()).catch((error) => console.error(`expiry ${key} failed`, error));
  }, Math.min(delay, 2_147_483_647));
  timer.unref?.();
  scheduled.set(key, timer);
  return timer;
}

export function cancelExpiry(kind, id) {
  const key = `${kind}:${id}`;
  const timer = scheduled.get(key);
  if (timer) clearTimeout(timer);
  scheduled.delete(key);
}

/** Recreate deadlines after a restart and catch any missed expiry. */
export function startSweeper(sweep, intervalMs = sweepIntervalMs) {
  const run = () => Promise.resolve(sweep()).catch((error) => console.error('delivery sweep failed', error));
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  run();
  return () => clearInterval(timer);
}

const inflight = new Map();

/**
 * Coalesce concurrent calls with the same key.
 * While the first call is in flight, later calls with the same key wait for it
 * and receive the same settled result (value or error).
 */
export function singleflight(key, fn) {
  const existing = inflight.get(key);
  if (existing) return existing;

  let promise;
  promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      // Only clear if this entry is still the active one.
      if (inflight.get(key) === promise) {
        inflight.delete(key);
      }
    });

  inflight.set(key, promise);
  return promise;
}

export default singleflight;

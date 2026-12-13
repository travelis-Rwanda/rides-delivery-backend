import config from "../config/index.js";

// Simple fixed-window limiter backed by an in-process Map.
const windows = new Map();

function createLimiter({ max, message, keyGenerator, skip }) {
  return function limiter(req, res, next) {
    if (skip?.(req)) return next();

    const key = keyGenerator(req);
    const now = Date.now();
    let entry = windows.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { resetAt: now + config.rateLimit.windowMs, count: 0 };
    }
    entry.count += 1;
    windows.set(key, entry);

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - entry.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({
        error: "Too Many Requests",
        message: message(req),
        timestamp: new Date().toISOString(),
      });
    }

    return next();
  };
}

const rateLimitMessage = (text) => () => ({
  error: "Too Many Requests",
  message: text,
  timestamp: new Date().toISOString(),
});

/** 100 requests per minute per authenticated user. */
const authenticatedLimiter = createLimiter({
  max: config.rateLimit.authenticated,
  message: rateLimitMessage(
    "Too many requests from this account, please try again later",
  ),
  skip: (req) => !req.user,
  keyGenerator: (req) => req.user?.id || req.ip,
});

/** 20 requests per minute per IP for anonymous callers. */
const unauthenticatedLimiter = createLimiter({
  max: config.rateLimit.unauthenticated,
  message: rateLimitMessage(
    "Too many requests from this IP, please try again later",
  ),
  skip: (req) => !!req.user,
  keyGenerator: (req) => req.ip,
});

/** Applies the appropriate limit based on authentication status. */
function rateLimiter(req, res, next) {
  if (req.user) return authenticatedLimiter(req, res, next);
  return unauthenticatedLimiter(req, res, next);
}

/** Strict limiter for sensitive operations (10 requests per minute). */
const strictLimiter = createLimiter({
  max: 10,
  message: rateLimitMessage("Too many attempts, please try again later"),
  keyGenerator: (req) => req.user?.id || req.ip,
});

export {
  rateLimiter,
  authenticatedLimiter,
  unauthenticatedLimiter,
  strictLimiter,
};

export default rateLimiter;

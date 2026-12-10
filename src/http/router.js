/**
 * Minimal router for node:http.
 *
 * It uses the familiar `(req, res, next)` middleware contract so controllers,
 * auth middleware and test doubles stay unchanged.
 * Supports nested routers, `:params`, prefix mounting, async handlers and
 * four-argument error middleware.
 */

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pathnameOf(url) {
  const pathname = (url || "/").split("?")[0] || "/";
  return pathname.startsWith("/") ? pathname : `/${pathname}`;
}

function compilePath(path, isUse) {
  if (path === "*" || path === "/*") {
    return { regex: /^\/.*/, keys: [], normalized: "*" };
  }

  const normalized = `/${String(path || "")
    .split("/")
    .filter(Boolean)
    .join("/")}`;

  if (normalized === "/") {
    // A root mount (`use('/')`) matches every path; an exact root route does not.
    return {
      regex: isUse ? /^\// : /^\/?$/,
      keys: [],
      normalized,
    };
  }

  const keys = [];
  const segments = normalized
    .slice(1)
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        keys.push(segment.slice(1));
        return "([^/]+)";
      }
      if (segment === "*") {
        keys.push("*");
        return ".*";
      }
      return escapeRegex(segment);
    });

  // Non-strict routing: a trailing slash is accepted for exact routes.
  // Prefix mounts use a lookahead so `/api` does not swallow `/api-docs`.
  const suffix = isUse ? "(?=/|$)" : "/?$";
  return {
    regex: new RegExp(`^/${segments.join("/")}${suffix}`),
    keys,
    normalized,
  };
}

function matchLayer(layer, url) {
  const pathname = pathnameOf(url);
  const match = layer.regex.exec(pathname);
  if (!match) return null;

  const params = {};
  for (let index = 0; index < layer.keys.length; index += 1) {
    const key = layer.keys[index];
    if (key === "*") continue;
    try {
      params[key] = decodeURIComponent(match[index + 1]);
    } catch {
      return null;
    }
  }

  const consumed = layer.isUse && layer.normalized !== "*" && layer.normalized !== "/"
    ? match[0]
    : "";

  return { params, consumed };
}

function stripConsumed(url, consumed) {
  const queryIndex = url.indexOf("?");
  const pathname = queryIndex === -1 ? url : url.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : url.slice(queryIndex);
  const rest = pathname.slice(consumed.length) || "/";
  return `${rest.startsWith("/") ? rest : `/${rest}`}${query}`;
}

function joinBase(base, consumed) {
  if (!base) return consumed;
  if (!consumed) return base;
  return `${base.replace(/\/$/, "")}/${consumed.replace(/^\//, "")}`;
}

/** Run a chain of middleware, propagating errors to four-argument handlers. */
function invokeChain(handlers, req, res, done, initialError) {
  let cursor = -1;

  function run(error) {
    if (res.writableEnded) return;

    const currentError = error !== undefined ? error : initialError;
    while (++cursor < handlers.length) {
      const handler = handlers[cursor];
      const isErrorHandler = handler.length === 4;

      if (currentError !== undefined && !isErrorHandler) continue;
      if (currentError === undefined && isErrorHandler) continue;

      let called = false;
      const next = (error) => {
        if (called || res.writableEnded) return;
        called = true;
        run(error);
      };
      const args = currentError !== undefined
        ? [currentError, req, res, next]
        : [req, res, next];

      try {
        const result = handler(...args);
        if (result && typeof result.then === "function") result.catch(next);
      } catch (error) {
        next(error);
      }
      return;
    }

    return done(currentError);
  }

  run(undefined);
}

export function createRouter() {
  const stack = [];

  function add(method, path, handlers) {
    const flattened = handlers.flat(Infinity).filter((fn) => typeof fn === "function");
    const isUse = method === null;
    const compiled = compilePath(path, isUse);
    stack.push({ method, isUse, ...compiled, handlers: flattened });
  }

  function router(req, res, done) {
    let index = 0;

    function dispatch(error) {
      if (res.writableEnded) return;

      if (error !== undefined) {
        while (index < stack.length) {
          const layer = stack[index++];
          const errorHandlers = layer.handlers.filter((fn) => fn.length === 4);
          if (!errorHandlers.length) continue;
          return invokeChain(errorHandlers, req, res, (nextError) => {
            if (nextError !== undefined) dispatch(nextError);
          }, error);
        }
        return done(error);
      }

      while (index < stack.length) {
        const layer = stack[index++];
        // Error middleware only runs when an error is in flight.
        if (layer.handlers.some((fn) => fn.length === 4)) continue;
        if (layer.method && layer.method !== req.method) continue;

        const match = matchLayer(layer, req.url);
        if (!match) continue;

        const previous = {
          url: req.url,
          baseUrl: req.baseUrl,
          params: req.params,
        };
        req.params = match.params;
        if (layer.isUse && match.consumed) {
          req.url = stripConsumed(req.url, match.consumed);
          req.baseUrl = joinBase(previous.baseUrl, match.consumed);
        }

        return invokeChain(layer.handlers, req, res, (layerError) => {
          req.url = previous.url;
          req.baseUrl = previous.baseUrl;
          req.params = previous.params;
          dispatch(layerError);
        });
      }

      return done();
    }

    dispatch();
  }

  router.use = (path, ...handlers) => {
    if (typeof path === "function" || Array.isArray(path)) {
      add(null, "/", [path, ...handlers]);
      return router;
    }
    add(null, path, handlers);
    return router;
  };

  for (const method of ["get", "post", "put", "patch", "delete", "options", "head"]) {
    router[method] = (path, ...handlers) => {
      add(method.toUpperCase(), path, handlers);
      return router;
    };
  }

  router.all = (path, ...handlers) => {
    for (const method of ["get", "post", "put", "patch", "delete", "options", "head"]) {
      add(method.toUpperCase(), path, handlers);
    }
    return router;
  };

  return router;
}

export default createRouter;

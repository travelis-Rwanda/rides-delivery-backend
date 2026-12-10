/**
 * Small convenience facade over Node's native http objects.
 *
 * The controllers and the existing middleware use a handful of convenience
 * helpers (`req.header`, `req.params`, `res.status().json()`, ...). Providing
 * them here lets the business logic stay untouched while the server itself
 * runs entirely on node:http.
 */

const MIME_TYPES = new Map([
  ['json', 'application/json; charset=utf-8'],
  ['html', 'text/html; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['js', 'text/javascript; charset=utf-8'],
  ['mjs', 'text/javascript; charset=utf-8'],
  ['txt', 'text/plain; charset=utf-8'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['heic', 'image/heic'],
  ['svg', 'image/svg+xml'],
  ['ico', 'image/x-icon'],
  ['map', 'application/json; charset=utf-8'],
]);

export function contentTypeFor(value) {
  if (!value) return 'application/octet-stream';
  if (value.includes('/')) return value;

  const extension = value.replace(/^\./, '').toLowerCase();
  return MIME_TYPES.get(extension) || 'application/octet-stream';
}

function pathnameOf(url) {
  const pathname = (url || '/').split('?')[0] || '/';
  return pathname.startsWith('/') ? pathname : `/${pathname}`;
}

/** Attach request helpers to a native IncomingMessage. */
export function decorateRequest(req) {
  Object.defineProperties(req, {
    originalUrl: { value: req.url, writable: true, configurable: true },
    baseUrl: { value: '', writable: true, configurable: true },
    params: { value: {}, writable: true, configurable: true },
    body: { value: undefined, writable: true, configurable: true },
    rawBody: { value: undefined, writable: true, configurable: true },
    user: { value: undefined, writable: true, configurable: true },
    path: {
      configurable: true,
      get() {
        return pathnameOf(this.url);
      },
    },
    query: {
      configurable: true,
      get() {
        const query = (this.url || '').split('?').slice(1).join('?');
        return Object.fromEntries(new URLSearchParams(query));
      },
    },
    ip: {
      configurable: true,
      get() {
        return (this.socket?.remoteAddress || '').replace(/^::ffff:/, '');
      },
    },
    protocol: {
      configurable: true,
      get() {
        return this.socket?.encrypted ? 'https' : 'http';
      },
    },
    header: {
      configurable: true,
      value(name) {
        return this.headers[String(name).toLowerCase()];
      },
    },
  });

  return req;
}

/** Attach response helpers to a native ServerResponse. */
export function decorateResponse(res) {
  Object.defineProperties(res, {
    status: {
      configurable: true,
      value(code) {
        this.statusCode = code;
        return this;
      },
    },
    type: {
      configurable: true,
      value(value) {
        this.setHeader('Content-Type', contentTypeFor(value));
        return this;
      },
    },
    json: {
      configurable: true,
      value(body) {
        if (!this.hasHeader('Content-Type')) {
          this.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
        this.end(body === undefined ? undefined : JSON.stringify(body));
        return this;
      },
    },
    send: {
      configurable: true,
      value(body) {
        if (body === undefined || body === null) {
          this.end();
          return this;
        }

        if (typeof body === 'object' && !Buffer.isBuffer(body)) {
          return this.json(body);
        }

        if (!this.hasHeader('Content-Type')) {
          this.setHeader('Content-Type', 'text/plain; charset=utf-8');
        }
        this.end(body);
        return this;
      },
    },
  });

  return res;
}

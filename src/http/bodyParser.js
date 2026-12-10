/**
 * JSON / urlencoded body parsing for node:http.
 *
 * multipart/form-data is deliberately left untouched: formidable reads the
 * raw request stream itself when a proof photo is uploaded.
 */

import { AppError } from '../errors.js';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function invalidJson() {
  const error = new AppError('VALIDATION_ERROR', 'Request body is not valid JSON', 400);
  error.type = 'entity.parse.failed';
  return error;
}

export function bodyParser(req, res, next) {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();

  if (!BODY_METHODS.has(req.method)) return next();
  if (!contentType.includes('json') && !contentType.includes('x-www-form-urlencoded')) return next();

  const chunks = [];
  let size = 0;
  let settled = false;

  const finish = (error) => {
    if (settled) return;
    settled = true;
    next(error);
  };

  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      finish(new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large', 413));
      return;
    }
    chunks.push(chunk);
  });

  req.on('error', (error) => finish(error));

  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    req.rawBody = raw;

    if (raw.length === 0) {
      req.body = {};
      return finish();
    }

    const text = raw.toString('utf8');
    if (contentType.includes('x-www-form-urlencoded')) {
      req.body = Object.fromEntries(new URLSearchParams(text));
      return finish();
    }

    try {
      req.body = JSON.parse(text);
      finish();
    } catch {
      finish(invalidJson());
    }
  });
}

export default bodyParser;

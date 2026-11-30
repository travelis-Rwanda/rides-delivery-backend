import { invalid } from '../errors.js';

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requireObject(value, field = 'body') {
  if (!isPlainObject(value)) throw invalid(`${field} must be an object`);
  return value;
}

export function requireString(value, field, { min = 1, max = 500, trim = true } = {}) {
  if (typeof value !== 'string') throw invalid(`${field} must be a string`);
  const result = trim ? value.trim() : value;
  if (result.length < min || result.length > max) {
    throw invalid(`${field} must be between ${min} and ${max} characters`);
  }
  return result;
}

export function optionalString(value, field, options = {}) {
  if (value === undefined || value === null || value === '') return null;
  return requireString(value, field, options);
}

export function requireInteger(value, field, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isInteger(value)) throw invalid(`${field} must be a whole number`);
  if (value < min || value > max) {
    throw invalid(`${field} must be between ${min} and ${max}`);
  }
  return value;
}

export function requireBoolean(value, field) {
  if (typeof value !== 'boolean') throw invalid(`${field} must be true or false`);
  return value;
}

export function requireOneOf(value, field, choices) {
  if (!choices.includes(value)) {
    throw invalid(`${field} must be one of: ${choices.join(', ')}`);
  }
  return value;
}

export function requireArray(value, field, { max } = {}) {
  if (!Array.isArray(value)) throw invalid(`${field} must be an array`);
  if (max !== undefined && value.length > max) {
    throw invalid(`${field} must contain at most ${max} items`);
  }
  return value;
}

export function requireContact(value, field) {
  const contact = requireObject(value, field);
  return {
    name: requireString(contact.name, `${field}.name`, { max: 120 }),
    phone: requireString(contact.phone, `${field}.phone`, { max: 40 }),
  };
}

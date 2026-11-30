import { invalid } from '../errors.js';

/**
 * Normalise a Rwandan mobile number to +2507XXXXXXXX.
 * Accepted inputs: 07X XXX XXX, 2507X..., +2507X..., with spaces/dashes/dots.
 * The second digit after 7 must be 2, 3, 8 or 9.
 */
export function normalisePhone(input) {
  if (typeof input !== 'string') throw invalid('phone must be a string');
  const digits = input.replace(/\D/g, '');
  let local = digits;

  if (local.startsWith('250') && local.length === 12) {
    local = local.slice(3);
  } else if (local.startsWith('0') && local.length === 10) {
    local = local.slice(1);
  }

  if (!/^7[2389]\d{7}$/.test(local)) {
    throw invalid('phone must be a valid Rwandan mobile number (+2507XXXXXXXX)');
  }
  return `+250${local}`;
}

export function isRwandanPhone(input) {
  try {
    normalisePhone(input);
    return true;
  } catch {
    return false;
  }
}

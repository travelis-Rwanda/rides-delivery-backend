import { normalisePhone, isRwandanPhone } from '../src/utils/phones.js';

describe('Rwandan phone normalisation', () => {
  test.each([
    ['0788123456', '+250788123456'],
    ['078 812 3456', '+250788123456'],
    ['250788123456', '+250788123456'],
    ['+250 788-123.456', '+250788123456'],
    ['0795123456', '+250795123456'],
  ])('%s becomes %s', (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });

  test.each(['0741234567', '0751234567', '0701234567', '12345'])('%s is rejected', (input) => {
    expect(isRwandanPhone(input)).toBe(false);
    expect(() => normalisePhone(input)).toThrow(/valid Rwandan mobile/);
  });
});

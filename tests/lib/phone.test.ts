import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPhone } from '../../src/lib/phone.ts';
test('phones', () => {
  assert.equal(formatPhone('+18066320332'), '(806) 632-0332'); assert.equal(formatPhone('8066320332'), '(806) 632-0332');
  assert.equal(formatPhone('806-741-1080'), '(806) 741-1080'); assert.equal(formatPhone('+381641234567'), '+381641234567');
  assert.equal(formatPhone('+18066320332 ext 4'), '+18066320332 ext 4'); assert.equal(formatPhone(null), '');
});

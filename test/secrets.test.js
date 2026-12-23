import test from 'node:test';
import assert from 'node:assert/strict';
import { protectToken, revealToken } from '../src/secrets.js';

test('user_token roundtrip (DPAPI on Windows, plain fallback otherwise)', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const stored = protectToken(token);
  assert.equal(revealToken(stored), token);
  assert.equal(revealToken(protectToken(token)), token);
  assert.equal(revealToken('plain-token'), 'plain-token');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, NetworkError } from '@rakhal/api-client';
import { googleAuthErrorMessageKey } from '../src/auth/auth-errors.ts';

test('a failed Google sign-in never reads as a wrong password', () => {
  const at = (status: number) => googleAuthErrorMessageKey(new ApiError(status, null));
  assert.equal(at(409), 'auth.google.error.usePassword');
  assert.equal(at(404), 'auth.google.error.unavailable');
  assert.equal(at(401), 'auth.google.error.failed');
  assert.equal(at(400), 'auth.google.error.failed');
  assert.equal(at(429), 'auth.error.rateLimited');
  assert.equal(at(503), 'auth.error.server');
  assert.equal(googleAuthErrorMessageKey(new NetworkError('offline')), 'auth.error.network');
});

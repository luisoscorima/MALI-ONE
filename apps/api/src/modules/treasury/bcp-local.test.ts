import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { bcpLocal } from './bcp-local';

test('BCP solo permite desarrollo local y rechaza inicios de otros orígenes', () => {
  const req = {
    headers: { host: 'localhost:3000', origin: 'https://example.org' },
    socket: { remoteAddress: '127.0.0.1' }, user: { id: 'ejemplo' },
  } as Parameters<typeof bcpLocal>[0];
  process.env.NODE_ENV = 'development';
  assert.equal(bcpLocal(req, 'status').running, false);
  assert.throws(() => bcpLocal(req, 'start'), ForbiddenException);
  req.headers.host = 'example.org';
  assert.throws(() => bcpLocal(req, 'rows'), ForbiddenException);
  req.headers.host = 'localhost:3000';
  process.env.NODE_ENV = 'production';
  assert.throws(() => bcpLocal(req, 'status'), ForbiddenException);
});

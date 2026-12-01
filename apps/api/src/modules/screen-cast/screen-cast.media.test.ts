import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { PrismaService } from '../../core/prisma/prisma.service';
import type { S3Service } from '../../core/s3/s3.service';
import { ScreenCastService } from './screen-cast.service';
import { ScreenCastController } from './screen-cast.controller';

test('configured media uses the scoped proxy and preserves byte ranges', async () => {
  const url = 'https://venue-media.s3.us-east-1.amazonaws.com/lobby/clips/welcome.mp4';
  const environment: Record<string, string> = {
    AWS_S3_BUCKET: 'mali-media',
    AWS_S3_SCREEN_CAST_BUCKET: 'venue-media',
    AWS_S3_SCREEN_CAST_PREFIX: 'lobby/clips',
  };
  const config = {
    get: (key: string) => environment[key],
    getOrThrow: (key: string) => environment[key],
  } as unknown as ConfigService;
  const calls: unknown[][] = [];
  const s3 = {
    getFileStream: (...args: unknown[]) => { calls.push(args); },
  } as unknown as S3Service;
  const prisma = {
    screenCastMonitor: {
      findUnique: async () => ({ id: 'screen', screenKey: 'lobby', playlistId: 'base' }),
    },
    screenCastScheduleOverride: { findFirst: async () => null },
    screenCastPlaylist: {
      findUnique: async () => ({
        id: 'base', activo: true, name: 'Lobby', items: [
          { mediaUrl: url, mediaType: 'video', durationMs: 10_000 },
          { mediaUrl: 'https://external.example/clip.mp4', mediaType: 'video', durationMs: 8_000 },
        ],
      }),
    },
  } as unknown as PrismaService;
  const service = new ScreenCastService(prisma, s3, config);

  const playlist = await service.getPublicConfig('lobby');
  assert.equal(playlist.items[0]?.playbackUrl, `/api/screen-cast/media?src=${encodeURIComponent(url)}`);
  assert.equal(playlist.items[1]?.playbackUrl, 'https://external.example/clip.mp4');

  await service.getPublicMedia(url, 'bytes=0-4095');
  assert.deepEqual(calls, [['lobby/clips/welcome.mp4', 'bytes=0-4095', 'venue-media', undefined]]);
  await assert.rejects(service.getPublicMedia(url.replace('lobby/clips', 'private'), 'bytes=0-'));
  await assert.rejects(service.getPublicMedia(url.replace('venue-media', 'different-bucket')));
  assert.equal(calls.length, 1);
});

test('closing the HTTP response cancels the pending S3 request', async () => {
  const response = Object.assign(new EventEmitter(), {
    destroyed: false,
    writableFinished: false,
  });
  let signal: AbortSignal | undefined;
  const controller = new ScreenCastController({
    getPublicMedia: (_url: string, _range: string, upstream: AbortSignal) => {
      signal = upstream;
      return new Promise((_, reject) => {
        upstream.addEventListener('abort', () => reject(upstream.reason), { once: true });
      });
    },
  } as unknown as ScreenCastService, null!, null!, null!);
  const request = { headers: { range: 'bytes=0-4095' } } as Request;
  const pending = controller.proxyMedia('fixture', request, response as unknown as Response);
  response.destroyed = true;
  response.emit('close');
  assert.equal(signal?.aborted, true);
  assert.equal(await pending, undefined);
});

test('closing an in-progress HTTP stream destroys its S3 body', async () => {
  const stream = new PassThrough();
  const response = Object.assign(new EventEmitter(), {
    destroyed: false,
    writableFinished: false,
    setHeader() {},
    status() {},
  });
  const controller = new ScreenCastController({
    getPublicMedia: async () => ({
      stream, contentType: 'video/mp4', contentLength: 4096,
      contentRange: 'bytes 0-4095/15426439',
    }),
  } as unknown as ScreenCastService, null!, null!, null!);
  const request = { headers: { range: 'bytes=0-4095' } } as Request;
  await controller.proxyMedia('fixture', request, response as unknown as Response);
  response.destroyed = true;
  response.emit('close');
  assert.equal(stream.destroyed, true);
});

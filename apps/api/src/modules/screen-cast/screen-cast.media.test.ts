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

test('identical source bytes reuse the stored video and proxy link across filenames and callers', async () => {
  const keys: string[] = [];
  const bucket = 'mali-media';
  const s3 = {
    headFile: async (key: string) => {
      keys.push(key);
      return { ContentLength: 7_000_000, Metadata: { 'duration-ms': '24780' } };
    },
    getPublicUrl: (key: string) => `https://${bucket}.s3.us-east-1.amazonaws.com/${key}`,
    getFileStream: async (key: string) => { assert.equal(key, keys[0]); },
  } as unknown as S3Service;
  const config = {
    get: () => undefined,
    getOrThrow: () => bucket,
  } as unknown as ConfigService;
  const playlistItems = {
    aggregate: async () => ({ _max: { sortOrder: null as number | null } }),
    create: async ({ data }: { data: object }) => data,
  };
  const prisma = {
    screenCastPlaylist: { findUnique: async () => ({ id: 'playlist' }) },
    screenCastPlaylistItem: playlistItems,
    $transaction: async <T>(fn: (tx: {
      screenCastPlaylistItem: typeof playlistItems;
    }) => Promise<T>) => fn({ screenCastPlaylistItem: playlistItems }),
  } as unknown as PrismaService;
  const service = new ScreenCastService(prisma, s3, config);
  // The successful HEAD path must return before trying to decode input bytes.
  const buffer = Buffer.from('same bytes');
  const file = { originalname: 'video.mp4', mimetype: 'video/mp4', buffer, size: buffer.length };
  const [first, second] = await Promise.all([
    service.uploadMedia(file),
    service.uploadMedia({ ...file, originalname: 'another-name.mp4' }),
  ]);
  assert.equal(keys.length, 1);
  assert.equal(first.key, second.key);
  assert.match(first.key, /^screen-cast\/videos\/v1\/[a-f\d]{64}\.mp4$/);
  assert.equal(first.url, second.url);
  assert.equal(first.optimizedBytes, 7_000_000);
  assert.equal(first.durationMs, 24_780);
  const upstream = new URL(first.url, 'https://mali.test').searchParams.get('src');
  assert.ok(upstream);
  await service.getPublicMedia(upstream, 'bytes=0-4095');
  const savedItem = await service.createPlaylistItem('playlist', {
    mediaUrl: second.url,
    mediaType: second.mediaType,
  });
  assert.equal(savedItem.mediaUrl, first.url);
  assert.equal(savedItem.durationMs, 24_780);

  const later = await service.uploadMedia(file);
  assert.equal(later.url, first.url);
  const differentBuffer = Buffer.from('different bytes');
  const different = await service.uploadMedia({
    ...file, buffer: differentBuffer, size: differentBuffer.length,
  });
  assert.notEqual(different.key, first.key);
});

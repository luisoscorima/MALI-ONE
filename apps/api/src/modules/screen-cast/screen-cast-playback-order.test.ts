import assert from 'node:assert/strict';
import test from 'node:test';
import { screenCastPlaybackOrder } from './screen-cast-playback-order';

test('moves leading videos behind the first still without changing cyclic order', () => {
  const items = [
    { id: 'v1', mediaType: 'video' },
    { id: 'v2', mediaType: 'video' },
    { id: 'i1', mediaType: 'image' },
    { id: 'i2', mediaType: 'gif' },
  ];

  assert.deepEqual(
    screenCastPlaybackOrder(items).map((item) => item.id),
    ['i1', 'i2', 'v1', 'v2'],
  );
  assert.deepEqual(items.map((item) => item.id), ['v1', 'v2', 'i1', 'i2']);
});

test('leaves image-first and video-only playlists unchanged', () => {
  assert.deepEqual(
    screenCastPlaybackOrder([
      { id: 'i1', mediaType: 'image' },
      { id: 'v1', mediaType: 'video' },
    ]).map((item) => item.id),
    ['i1', 'v1'],
  );
  assert.deepEqual(
    screenCastPlaybackOrder([
      { id: 'v1', mediaType: 'video' },
      { id: 'v2', mediaType: 'video' },
    ]).map((item) => item.id),
    ['v1', 'v2'],
  );
});

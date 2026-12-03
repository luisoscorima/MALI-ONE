type OrderedScreenCastItem = {
  mediaType: 'image' | 'video' | 'gif' | string;
};

/**
 * A playlist is cyclic, so moving a leading block of videos behind the first
 * still preserves its sequence while giving the kiosk a cheap first frame.
 * The player can then preload the upcoming video while the stills are shown.
 */
export function screenCastPlaybackOrder<T extends OrderedScreenCastItem>(
  items: readonly T[],
): T[] {
  const firstStill = items.findIndex((item) => item.mediaType !== 'video');
  if (firstStill <= 0) return [...items];
  return [...items.slice(firstStill), ...items.slice(0, firstStill)];
}

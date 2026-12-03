-- Normalize legacy ties/gaps deterministically before enforcing one position
-- per item inside a playlist.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "playlistId"
      ORDER BY "sortOrder" ASC, "id" ASC
    ) - 1 AS "nextSortOrder"
  FROM "ScreenCastPlaylistItem"
)
UPDATE "ScreenCastPlaylistItem" AS item
SET "sortOrder" = ranked."nextSortOrder"
FROM ranked
WHERE item."id" = ranked."id";

DROP INDEX IF EXISTS "ScreenCastPlaylistItem_playlistId_sortOrder_idx";

CREATE UNIQUE INDEX "ScreenCastPlaylistItem_playlistId_sortOrder_key"
ON "ScreenCastPlaylistItem"("playlistId", "sortOrder");

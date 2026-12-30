import { MediaCategory } from '@prisma/client';

export const PROFILE_KEY_PREFIX = 'profile/';

export interface MediaKeys {
  full: string;
  thumb: string;
}

/**
 * Object keys for an asset's variants (RAKHAL-009). Tenant-scoped and
 * non-guessable — `farmId` and `mediaId` are cuids (not sequential), so keys
 * can't be enumerated. Grouping by `mediaId` keeps an asset's variants together.
 */
export function buildMediaKeys(
  farmId: string,
  category: MediaCategory,
  mediaId: string,
): MediaKeys {
  // Farm profile pictures are shown to other farms (ADR-010): their signed URL must not carry the internal farm id.
  const base =
    category === MediaCategory.FARM
      ? `${PROFILE_KEY_PREFIX}${mediaId}`
      : `farms/${farmId}/${category.toLowerCase()}/${mediaId}`;
  return { full: `${base}/full.jpg`, thumb: `${base}/thumb.jpg` };
}

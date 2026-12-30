/** `GET /settings/farm` as the Farm profile reads it. Pure: node --test imports it. */
export interface FarmProfile {
  name: string;
  publicId: string | null;
  description: string | null;
  division: string | null;
  district: string | null;
  upazila: string | null;
  /** The server lets only the owner change details and pictures. */
  canEdit: boolean;
  logoUrl: string | null;
  coverUrl: string | null;
}

export type FarmImageKind = 'logo' | 'cover';

/** Crop frame per picture; the cover frame is also the shape it is shown in. */
export const IMAGE_ASPECT: Record<FarmImageKind, [number, number]> = { logo: [1, 1], cover: [3, 1] };

const rec = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

export function parseFarm(raw: unknown): FarmProfile | null {
  const d = rec(raw);
  const name = str(d.farm_name);
  if (!name) return null;
  return {
    name,
    publicId: str(d.public_id),
    description: str(d.description),
    division: str(d.division),
    district: str(d.district),
    upazila: str(d.upazila),
    canEdit: d.can_edit === true,
    logoUrl: str(rec(d.logo).full_url) ?? str(rec(d.logo).thumb_url),
    // The thumb is a square crop, so a cover needs the full picture.
    coverUrl: str(rec(d.cover).full_url),
  };
}

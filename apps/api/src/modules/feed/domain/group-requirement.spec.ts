import { bandsFromSettings } from './program-fit';
import { DEFAULT_REQUIREMENT_SETTINGS } from './requirement-settings';
import { mixedGroupWarning } from './group-requirement';
import type { Requirements } from './requirements';

const req = (dmKg: number, cpKg: number, meMj: number): Requirements =>
  ({ dmKg, cpKg, meMj }) as Requirements;

const DEFAULT_FIT_BANDS = bandsFromSettings(DEFAULT_REQUIREMENT_SETTINGS);

describe('mixedGroupWarning', () => {
  it('returns null for a group of one or a similar group', () => {
    expect(mixedGroupWarning([req(15, 2, 150)], DEFAULT_FIT_BANDS)).toBeNull();
    expect(
      mixedGroupWarning(
        [req(15, 2, 150), req(15.5, 2.05, 152)],
        DEFAULT_FIT_BANDS,
      ),
    ).toBeNull();
  });

  it('warns when one member needs more than the mean by more than the band', () => {
    // CP needs 1, 1, 4 -> mean 2, the third needs +100% (band 10)
    const w = mixedGroupWarning(
      [req(15, 1, 150), req(15, 1, 150), req(15, 4, 150)],
      DEFAULT_FIT_BANDS,
    );
    expect(w).toEqual({
      nutrient: 'cp',
      maxOverMeanPct: 100,
      underfedMembers: 1,
      memberCount: 3,
    });
  });

  it('uses the farm band: a wider band tolerates the same spread', () => {
    const members = [req(15, 2, 150), req(15, 2, 150), req(15, 2.6, 150)];
    expect(mixedGroupWarning(members, DEFAULT_FIT_BANDS)).not.toBeNull();
    expect(
      mixedGroupWarning(members, { ...DEFAULT_FIT_BANDS, cpBelowPct: 40 }),
    ).toBeNull();
  });
});

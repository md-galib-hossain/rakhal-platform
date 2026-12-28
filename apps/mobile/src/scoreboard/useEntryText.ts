/** The words of one place, shared by the podium, the rows and the pinned own place, so all three read the same. */
import { useFormat } from '../i18n/useFormat.ts';
import { districtByName } from './districts.ts';
import { changeLabel, points, type BoardEntry } from './scoreboard-model.ts';
import { useBoardText } from './useBoardText.ts';

export function useEntryText(entry: BoardEntry, markOwn: boolean) {
  const { t } = useBoardText();
  const format = useFormat();
  const known = districtByName(entry.district);
  const rank = format.numberSafe(entry.rank);
  const score = points(entry.score, format);
  const change = changeLabel(entry.change, t, format);
  const farm = [markOwn ? entry.farmName : null, markOwn ? (known ? t(known.labelKey) : entry.district) : null];
  // Never through `t`: an ID keeps its Latin digits in Bangla too, or nobody could type it.
  const id = markOwn && entry.publicId !== entry.title ? entry.publicId : null;
  const litres = entry.litres === null ? null : t('board.litres', { litres: points(entry.litres, format) });
  const present = (parts: (string | null)[]) => parts.filter((part): part is string => !!part);
  const label = present([
    t('board.rank', { rank }),
    entry.title,
    markOwn && entry.own ? t('board.you') : null,
    entry.publicId ? `${t('board.id')} ${entry.publicId}` : null,
    ...farm,
    entry.tag,
    litres,
    t('aqr.partPoints', { points: score, max: format.numberSafe(100) }),
    change,
  ]).join(', ');
  return {
    t,
    rank,
    score,
    change,
    label,
    /** For a row. The tag stays out where the farm is shown: too much to read; the label still has it. */
    details: present(markOwn ? [id, ...farm, litres] : [entry.tag === entry.title ? null : entry.tag, litres]),
    /** The short set, for a podium banner. */
    facts: present(markOwn ? [id, entry.isFarm ? farm[1]! : (farm[0] ?? null)] : [litres]),
    /** Own animals explain their score, all others open their profile. */
    hint: t(entry.cattleId !== null ? 'aqr.open' : 'board.openProfile'),
  };
}

/** Scoreboard model (T-20261227-galib-11): every server code has words, numbers come from the server, privacy fields stay empty. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bindFormatters } from '../src/i18n/formatters.ts';
import { translate } from '../src/i18n/translate.ts';
import type { MessageKey } from '../src/i18n/messages.ts';
import { contrastRatio } from '../scripts/lib/contrast.ts';
import { boardArt as art } from '../src/theme/mobile-only.ts';
import { DISTRICTS, districtByName } from '../src/scoreboard/districts.ts';
import {
  boardPath,
  boardQuery,
  changeLabel,
  changeText,
  lineText,
  missingText,
  monthLabel,
  parseAqr,
  parseBoard,
  profilePath,
  ruleTexts,
  signed,
  BADGE_HOW_KEYS,
  GUIDE,
  BADGE_KEYS,
  badgeShelf,
  canOpen,
  coatIndex,
  metalOf,
  nextStreakGoal,
  type BoardFilter,
} from '../src/scoreboard/scoreboard-model.ts';

const f = bindFormatters('en', 'latn');
const en = (key: MessageKey, params?: Record<string, string | number>) => translate('en', key, params);
const bn = (key: MessageKey, params?: Record<string, string | number>) => translate('bn', key, params);

const api = (file: string) => readFileSync(fileURLToPath(new URL(`../../api/src/modules/rating/${file}`, import.meta.url).href), 'utf8');

test('every line code, missing reason and badge the API can send has its own text', () => {
  const src = api('domain/rate-animal.ts');
  const other = en('aqr.line.other');
  const missingOther = en('aqr.missing.other');
  const codes = [...src.matchAll(/'([a-z]+(?:_[a-z]+)*)'/g)].map((m) => m[1]!);
  const lines = codes.filter((c) => /^(milk_|health_|sick_|missed_|pregnant|calving_|open_|repeat_|abortion|stillbirth|dry_|heifer_|growth$|colostrum(_|$))/.test(c));
  assert.ok(new Set(lines).size >= 20, `found ${new Set(lines).size}`);
  for (const code of lines) assert.notEqual(lineText({ code, points: 1, params: {} }, en, f), other, code);
  for (const code of ['few_milk_records', 'newly_calved', 'no_birth_date', 'no_recent_weight', 'category_not_rated', 'not_in_herd'])
    assert.notEqual(missingText({ code, params: {} }, en, f), missingOther, code);
  const badges = [...api('application/badge.service.ts').matchAll(/'([A-Z]+(?:_[A-Z0-9]+)+)'/g)].map((m) => m[1]!);
  assert.ok(badges.length >= 8);
  for (const code of badges) assert.ok((BADGE_KEYS as Record<string, MessageKey>)[code] && (BADGE_HOW_KEYS as Record<string, MessageKey>)[code], code);
});

test('lines read as sentences, with a fallback for a code this version does not know', () => {
  const line = (code: string, params: Record<string, unknown> = {}) => lineText({ code, points: 1, params }, en, f);
  assert.equal(line('milk_yield', { litres: 22, expected: 17.5 }), '22 L a day. 17.5 L is usual at this stage.');
  assert.equal(line('milk_steady', { drops: 0 }), 'Milk is steady');
  assert.equal(line('milk_steady', { drops: 2 }), 'Days with a sudden drop: 2');
  assert.equal(line('sick_active', { condition: 'MASTITIS', severity: 'HIGH', repeat: 0, days_left: null }), 'Mastitis (High), under treatment');
  assert.equal(
    line('sick_recovered', { condition: null, severity: 'LOW', repeat: 1, days_left: 9 }),
    'Sickness (Low), recovered. Points are fully back in 9 days. Same disease came back, so it costs 1.5 times',
  );
  assert.equal(line('something_new', { constructor: 1 }), 'Other');
  assert.equal(line('constructor'), 'Other');
});

test('the rules use the server numbers and leave out a rule without them', () => {
  const rules = {
    part_max: { COW: { milk: 55, health: 25, breeding: 20 } },
    milk: { windowDays: 30, yieldAtExpected: 30, yieldMax: 45, steadyMax: 10 },
    sickness: { LOW: { points: 3, fadeDays: 30 }, MEDIUM: { points: 6 }, HIGH: { points: 12 }, CRITICAL: { points: 20, fadeDays: 90 } },
    repeat: { withinDays: 90 },
    missed_care: { points: 2 },
    breeding: { openTiers: [[120, 20]] },
  };
  const text = ruleTexts('COW', rules, en, f);
  assert.equal(text.length, 7);
  assert.equal(text[6], en('aqr.rules.tieCow'));
  assert.match(text[0]!, /^Milk, 55 points: .*last 30 days.*earns 30, 1\.5 times as much earns 45\./);
  assert.match(text[2]!, /takes 3 \(low\), 6 \(medium\), 12 \(high\) or 20 \(critical\).*30 to 90 days/);
  assert.match(text[4]!, /within 120 days/);
  assert.ok(ruleTexts('COW', rules, bn, bindFormatters('bn', 'beng'))[0]!.includes('৫৫'));
  assert.deepEqual(ruleTexts('CALF', {}, en, f), [en('aqr.rules.daily'), en('aqr.rules.tieYoung')]);
});

test('the guide shows the numbers the server uses', () => {
  const rules = api('domain/aqr-rules.ts');
  const number = (name: string, from: string) => Number(new RegExp(`${name}: (\\d+)`).exec(from)?.[1]);
  const partMax = rules.slice(rules.indexOf('PART_MAX'));
  for (const type of ['COW', 'HEIFER', 'CALF'] as const) {
    const block = partMax.slice(partMax.indexOf(`${type}: {`)).split('}')[0]!;
    for (const [part, max] of Object.entries(GUIDE.parts[type])) assert.equal(number(part, block), max, `${type} ${part}`);
  }
  const farm = rules.slice(rules.indexOf('FARM_RULES'));
  for (const [part, max] of Object.entries(GUIDE.parts.FARM)) assert.equal(number(`${part}Max`, farm), max, part);
  for (const key of ['minLoggedDays', 'windowDays', 'onTimeDays'] as const) assert.equal(number(key, farm), GUIDE[key], key);
  for (const parts of Object.values(GUIDE.parts)) assert.equal(Object.values(parts).reduce((a, b) => a + b, 0), 100);
});

test('no score stays null, never 0', () => {
  const a = parseAqr({ name: 'Rani', category: 'COW', score: null, missing: { code: 'few_milk_records', params: { logged: 2, needed: 7 } }, parts: [{ key: 'milk', max: 55, points: null, lines: [] }] });
  assert.equal(a.score, null);
  assert.equal(a.parts[0]!.points, null);
  assert.equal(missingText(a.missing!, en, f), 'Log her milk on 7 days to get a score. 2 done so far.');
  assert.equal(changeText(null, 50, en, f), null);
  assert.equal(changeText(50, null, en, f), null);
  assert.equal(changeText(52.5, 50, en, f), '+2.5 since last month');
  assert.equal(changeText(50, 50, en, f), 'Same as last month');
  assert.equal(signed(-3, f), '−3');
});

test('queries match the API and pages continue by number', () => {
  const base: BoardFilter = { view: 'mine', category: 'HEIFER', herdSize: '11-50', area: 'district', month: null };
  assert.equal(boardPath('mine'), '/scoreboard/animals');
  assert.deepEqual(boardQuery(base, null), { category: 'HEIFER', month: undefined, page: 1, per_page: 50 });
  assert.deepEqual(boardQuery({ ...base, view: 'animals' }, '2'), { scope: 'district', view: 'star_cows', category: 'HEIFER', month: undefined, page: '2', per_page: 50 });
  assert.deepEqual(boardQuery({ ...base, view: 'farms', month: '2026-11' }, null), { scope: 'district', view: 'top_firms', herd_size: '11-50', month: '2026-11', page: 1, per_page: 50 });
  const page = parseBoard({
    entries: [{ rank: 1, rank_change: null, name: 'Lali', farm_name: 'Rahim Dairy', district: 'Pabna', score: 90, is_own: false, cattle_id: null, tag: null, litres_per_day: null }],
    own: [{ rank: 9, rank_change: -2, name: 'Rani', farm_name: 'Mine', score: 70, is_own: true, cattle_id: 'c1' }],
    meta: { page: 1, has_more: true },
  });
  assert.equal(page.nextCursor, '2');
  assert.deepEqual([page.items[0]!.title, page.items[0]!.farmName, page.items[0]!.cattleId], ['Lali', 'Rahim Dairy', null]);
  assert.equal(canOpen(page.items[0]!), false);
  assert.equal(page.own[0]!.rank, 9);
  const ids = parseBoard({ entries: [{ rank: 1, name: null, farm_name: 'Jamuna Dairy', public_id: 'A-7K4M2X', cattle_id: null, score: 1 }, { rank: 1, farm_name: 'Jamuna Dairy', farm_public_id: 'F-7K4M2', score: 1 }] }).items;
  assert.deepEqual(ids.map((e) => [e.title, e.farmName, e.publicId, e.isFarm, canOpen(e)]), [
    ['A-7K4M2X', 'Jamuna Dairy', 'A-7K4M2X', false, true],
    ['Jamuna Dairy', null, 'F-7K4M2', true, true],
  ]);
  assert.equal(profilePath({ kind: 'farm', publicId: 'F-7K4M2' }), '/scoreboard/farms/F-7K4M2');
  assert.deepEqual([null, 0, 3, -2].map((c) => changeLabel(c, en, f)), ['New', 'Same place', 'Up 3', 'Down 2']);
});

test('months and districts', () => {
  assert.equal(monthLabel('2026-12', 'en', 'latn'), 'December 2026');
  assert.equal(monthLabel('2026-12', 'bn', 'beng'), 'ডিসেম্বর ২০২৬');
  assert.equal(new Set(DISTRICTS.map((d) => d.name)).size, 64);
  assert.equal(new Set(DISTRICTS.map((d) => d.division)).size, 8);
  assert.equal(districtByName(' gazipur ')?.division, 'Dhaka');
  assert.equal(districtByName(null), undefined);
});

test('text on the stage, the banners and the gold keeps 4.5:1', () => {
  const pairs: [string, string, string][] = [
    ...[art.stage, art.stageTop, art.stageRaised].flatMap((bg): [string, string, string][] => [
      ['white on stage', art.onStage, bg],
      ['muted on stage', art.onStageMuted, bg],
      ['gold on stage', art.gold, bg],
    ]),
    ...Object.values(art.metals).flatMap((m): [string, string, string][] => [
      ['white on banner', art.onStage, m.banner],
      ['gold on banner', art.gold, m.banner],
      ['number on bell', art.ink, m.mid],
    ]),
    ['ink on gold', art.ink, art.gold],
  ];
  for (const [name, fg, bg] of pairs) assert.ok(contrastRatio(fg, bg) >= 4.5, `${name} ${fg} on ${bg}: ${contrastRatio(fg, bg)}`);
});

test('badge shelf shows every badge, earned ones first; streak goals follow the days', () => {
  const won = { code: 'TOP_MILKER', key: '2026-11', earnedAt: null, cattleId: 'c1', name: 'Rani' };
  const shelf = badgeShelf([won, { ...won, key: '2026-10' }, { ...won, code: 'UNKNOWN' }]);
  assert.equal(shelf.length, 8);
  assert.equal(shelf[0]?.code, 'TOP_MILKER');
  assert.equal(shelf[0]?.earned.length, 2);
  assert.ok(shelf.slice(1).every((b) => b.earned.length === 0));
  assert.deepEqual(nextStreakGoal(0), { goal: 7, left: 7 });
  assert.deepEqual(nextStreakGoal(7), { goal: 30, left: 23 });
  assert.equal(nextStreakGoal(100), null);
});

test('medals go by place, and an animal keeps its drawn coat', () => {
  assert.deepEqual([1, 2, 3, 4, 0].map(metalOf), [1, 2, 3, null, null]);
  assert.equal(coatIndex('রানী', 4), coatIndex('রানী', 4));
  for (const name of ['', 'Rani', 'লালী']) assert.ok(coatIndex(name, 4) >= 0 && coatIndex(name, 4) < 4);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindFormatters } from '../src/i18n/formatters.ts';
import { translate } from '../src/i18n/translate.ts';
import {
  changeText,
  figure,
  headline,
  makeErrorKey,
  metricLabel,
  parseDetail,
  parseDocument,
  parseMonths,
  rowName,
  sectionLabel,
  visibleSections,
  type Translate,
} from '../src/reports/reports-model.ts';

const t: Translate = (key, params) => translate('en', key, params);
const format = bindFormatters('en', 'latn');
const value = (n: number, unit: string) => ({ state: 'value' as const, value: n, unit });
const metric = (metricId: string, v: unknown, extra: object = {}) => ({ metricId, value: v, source: null, comparison: null, ...extra });
const section = (domain: string, metrics: unknown[]) => ({ id: domain, domain, titleKey: `reports.section.${domain}`, metrics });

test('months: keeps order, drops junk, a month without a report has none', () => {
  const months = parseMonths({
    items: [
      { month: '2026-11', report: { id: 'r1', status: 'COMPLETED', hasPdf: true, errorCategory: null } },
      { month: '2026-10', report: null },
      { month: 'soon', report: null },
    ],
  });
  assert.deepEqual(months, [
    { month: '2026-11', report: { id: 'r1', status: 'COMPLETED', hasPdf: true, errorCategory: null } },
    { month: '2026-10', report: null },
  ]);
  assert.equal(parseMonths({}), null);
  assert.equal(parseDetail({ id: 'x', status: 'NOPE' }), null);
});

test('document: reading order, money as a statement, empty sections dropped, finance only with access', () => {
  const doc = parseDocument({
    sections: [
      section('health', [metric('health.cases_opened', value(3, 'cases'))]),
      section('finance', [metric('finance.net_cash_flow', value(-5, 'BDT')), metric('finance.opening_cash_balance', value(10, 'BDT'))]),
      section('milk', [metric('milk.total_yield', value(100, 'L'))]),
      section('feed', []),
    ],
  })!;
  assert.deepEqual(doc.sections.map((s) => s.domain), ['milk', 'finance', 'health']);
  assert.deepEqual(doc.sections[1]!.metrics.map((m) => m.id), ['finance.opening_cash_balance', 'finance.net_cash_flow']);
  assert.deepEqual(visibleSections(doc, false).map((s) => s.domain), ['milk', 'health']);
  const top = headline(doc.sections);
  assert.equal(top.lead?.id, 'milk.total_yield');
  assert.deepEqual(top.rest.map((m) => m.id), ['finance.net_cash_flow', 'health.cases_opened']);
  assert.equal(headline(visibleSections(doc, false)).rest.some((m) => m.id.startsWith('finance.')), false);
});

test('a figure that was not recorded is never 0', () => {
  assert.equal(figure(t, format, { state: 'missing' }), 'Not recorded');
  assert.equal(figure(t, format, { state: 'not_calculated' }), 'Not calculated');
  assert.equal(figure(t, format, { state: 'not_applicable' }), '—');
  assert.equal(figure(t, format, value(0, 'L')), '0 L');
});

test('figures: units, taka sign, at most two decimals, no "1 items"', () => {
  assert.equal(figure(t, format, value(4494.2, 'L')), '4,494.2 L');
  assert.equal(figure(t, format, value(-3050, 'BDT')), '−৳3,050');
  assert.equal(figure(t, format, value(88.888888, '%')), '88.89%');
  assert.equal(figure(t, format, value(1, 'items')), '1');
  assert.equal(figure(t, format, value(12.5, 'BDT/L')), '৳12.50 per litre'.replace('.50', '.5'));
});

test('change: signed, one decimal; none across zero or without a previous figure', () => {
  const compare = (current: number, previous: number, percentChange: number | null) => ({ current: value(current, 'L'), previous: value(previous, 'L'), percentChange });
  assert.equal(changeText(format, compare(75, 100, -25.2983)), '−25.3%');
  assert.equal(changeText(format, compare(150, 100, 50)), '+50%');
  assert.equal(changeText(format, compare(-5, 100, -105)), null);
  assert.equal(changeText(format, compare(5, 0, null)), null);
  assert.equal(changeText(format, null), null);
});

test('words: every id has text in this app, an unknown id stays readable', () => {
  assert.equal(metricLabel(t, 'milk.total_yield'), 'Milk collected');
  assert.notEqual(metricLabel(t, 'finance.expenses_by_category.TRANSFER_FEE'), 'Transfer fee');
  assert.equal(metricLabel(t, 'milk.brand_new_thing'), 'Brand new thing');
  assert.equal(sectionLabel(t, { id: 'r', domain: 'reproduction', titleKey: 'reports.section.reproduction', metrics: [] }), 'Breeding');
  assert.equal(rowName(t, { key: 'cmuf4u7sy000ec0fcxmfrcdqx', label: null, value: { state: 'missing' } }), 'Removed animal');
});

test('a failed "Prepare" says why', () => {
  assert.equal(makeErrorKey(Object.assign(new Error(), { name: 'NetworkError' })), 'report.error.offline');
  assert.equal(makeErrorKey({ status: 403, body: null }), 'report.error.forbidden');
  assert.equal(makeErrorKey({ status: 429, body: { details: { reason: 'REPORT_TOO_MANY_IN_FLIGHT' } } }), 'report.error.busy');
  assert.equal(makeErrorKey(new Error('x')), 'report.error.make');
});

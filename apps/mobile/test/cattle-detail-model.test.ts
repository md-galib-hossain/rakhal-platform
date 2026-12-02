import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPhaseBar,
  buildReproductionTimeline,
  calvingsShown,
  feedIntakeSummary,
  milkFigures,
  overviewCards,
  parseCowTasks,
  parseCattleFeedProgram,
  parseDmiComparison,
  parseFeedIntakeTrend,
  parseFeedRequirement,
  parseFeedRequirementDetail,
  parseResolvedRation,
  taskDueDayDiff,
  cleanTaskDetails,
  userInitials,
  parseFinance,
  parseHealthSummary,
  parseOverview,
  parsePedigree,
  parseReproductionSummary,
  parseTimelineEvents,
  parseUpcomingEvents,
  weightTrend,
} from '../src/cattle/cattle-detail-model.ts';

test('parseOverview parses milk records, weight history, and bcs', () => {
  const raw = {
    aqr_score: 85,
    avg_daily_yield_7d: 14.2,
    last_weight_kg: 420,
    recent_milk_records: [
      { date: '2026-11-20', morning_l: 7, noon_l: 0, evening_l: 7, night_l: 0, total_l: 14 },
      { date: '2026-11-21', morning_l: 8, noon_l: 0, evening_l: 7, night_l: 0, total_l: 15 },
    ],
    weight_history: [
      { date: '2026-10-15', weight_kg: 410 },
      { date: '2026-11-15', weight_kg: 420 },
    ],
    bcs_records: [{ date: '2026-11-10', score: 3.5 }],
  };

  const parsed = parseOverview(raw);
  assert.ok(parsed);
  assert.equal(parsed.aqr_score, 85);
  assert.equal(parsed.avg_daily_yield_7d, 14.2);
  assert.equal(parsed.last_weight_kg, 420);
  assert.equal(parsed.recent_milk_records.length, 2);
  assert.equal(parsed.weight_history.length, 2);
  assert.equal(parsed.bcs_records.length, 1);
});

test('parseOverview normalizes ISO timestamp dates to YYYY-MM-DD', () => {
  const raw = {
    recent_milk_records: [
      { date: '2026-11-23T08:30:00.000Z', morning_l: 10, total_l: 10 },
    ],
    weight_history: [
      { date: '2026-11-20T12:00:00.000Z', weight_kg: 450 },
    ],
    bcs_records: [
      { date: '2026-11-15T00:00:00.000Z', score: 3.25 },
    ],
  };
  const parsed = parseOverview(raw);
  assert.ok(parsed);
  assert.equal(parsed.recent_milk_records[0]?.date, '2026-11-23');
  assert.equal(parsed.weight_history[0]?.date, '2026-11-20');
  assert.equal(parsed.bcs_records[0]?.date, '2026-11-15');
});

test('parseReproductionSummary parses female repro metrics', () => {
  const raw = {
    status: 'PREGNANT',
    currentLactation: 2,
    dim: 120,
    totalCalvings: 2,
    totalPregnancies: 2,
    totalAbortions: 0,
    conceptionRate: 80,
    expectedCalvingDate: '2027-04-10',
    daysPregnant: 95,
    lastBreeding: '2026-08-15',
    daysOpen: 60,
  };

  const parsed = parseReproductionSummary(raw);
  assert.ok(parsed);
  assert.equal(parsed.status, 'PREGNANT');
  assert.equal(parsed.currentLactation, 2);
  assert.equal(parsed.dim, 120);
  assert.equal(parsed.daysPregnant, 95);
  assert.equal(parsed.daysOpen, 60);
});

test('parseHealthSummary parses active cases and withdrawal alerts', () => {
  const raw = {
    activeCases: [
      {
        id: 'hc-1',
        caseCode: 'HC-001',
        note: 'Fever treated',
        condition: 'FEVER',
        careType: 'CURATIVE',
        priority: 'HIGH',
        status: 'OPEN',
        startDate: '2026-11-20',
        currentStep: 2,
        totalSteps: 3,
      },
    ],
    ongoingTreatment: true,
    activeWithdrawals: [
      {
        id: 'w-1',
        milkWithdrawalUntil: '2026-11-28',
        meatWithdrawalUntil: null,
      },
    ],
    safetyWithdrawalWarning: true,
  };

  const parsed = parseHealthSummary(raw, '2026-11-22');
  assert.ok(parsed);
  assert.equal(parsed.activeCases.length, 1);
  assert.equal(parsed.activeCases[0]?.condition, 'FEVER');
  assert.equal(parsed.activeWithdrawals.length, 1);
  assert.equal(parsed.activeWithdrawals[0]?.kind, 'milk');
  assert.equal(parsed.activeWithdrawals[0]?.daysLeft, 6);
});

test('parsePedigree parses self, dam, sire, siblings and offspring', () => {
  const raw = {
    self: { id: 'c1', name: 'Lokkhi', tag: 'GALIB_DAIRY_1-001' },
    dam: { id: 'dam-1', name: 'Shundori', tag: 'GALIB_DAIRY_1-002' },
    sire: { id: 'sire-1', name: 'Bahadur', tag: 'SIRE-999', is_external: true },
    siblings: [{ id: 'sib-1', name: 'Tara', tag: 'GALIB_DAIRY_1-003' }],
    offspring: [
      { id: 'calf-1', name: 'Bachur 1', tag: 'GALIB_DAIRY_1-010', gender: 'FEMALE', birth_date: '2026-03-01' },
    ],
  };

  const parsed = parsePedigree(raw);
  assert.ok(parsed);
  assert.equal(parsed.dam?.name, 'Shundori');
  assert.equal(parsed.sire?.is_external, true);
  assert.equal(parsed.siblings.length, 1);
  assert.equal(parsed.offspring.length, 1);
  assert.equal(parsed.offspring[0]?.tag, 'GALIB_DAIRY_1-010');
});

test('parseFinance parses profit, breakdown and chart points', () => {
  const raw = {
    period: '2026-11',
    total_income: 18500,
    total_cost: 11200,
    net_profit: 7300,
    expense_breakdown: { feed: 8000, health: 2000, breeding: 1200, others: 0 },
    income_breakdown: { milk_sales: 18500, calf_sales: 0 },
    monthly_chart: [
      { month: '2026-10', income: 17000, cost: 10500 },
      { month: '2026-11', income: 18500, cost: 11200 },
    ],
  };

  const parsed = parseFinance(raw);
  assert.ok(parsed);
  assert.equal(parsed.period, '2026-11');
  assert.equal(parsed.total_income, 18500);
  assert.equal(parsed.net_profit, 7300);
  assert.equal(parsed.expense_breakdown.feed, 8000);
  assert.equal(parsed.monthly_chart.length, 2);
});

test('parseFeedRequirement parses energy and protein tables', () => {
  const raw = {
    requirements: {
      dm_kg: 14.5,
      cp_kg: 2.1,
      me_mj: 145,
      ne_mcal: 22.5,
      energy_density_mj_per_kg_dm: 10,
      cp_pct_of_dm: 14.5,
      rdp_pct: 65,
      rup_pct: 35,
    },
  };

  const parsed = parseFeedRequirement(raw);
  assert.ok(parsed);
  assert.equal(parsed.dm_kg, 14.5);
  assert.equal(parsed.cp_kg, 2.1);
  assert.equal(parsed.me_mj, 145);
  assert.equal(parsed.rdp_pct, 65);
});

test('parseTimelineEvents maps event groups correctly', () => {
  const raw = [
    { id: 'ev-1', type: 'HEAT', eventAt: '2026-11-01', notes: 'Standing heat' },
    { id: 'ev-2', type: 'VACCINATION', eventAt: '2026-11-05', notes: 'FMD vaccine' },
    { id: 'ev-3', type: 'WEIGHT', eventAt: '2026-11-10', notes: 'Regular weighing' },
    { id: 'ev-4', type: 'MOVE', eventAt: '2026-11-12', notes: 'Moved to Shed A' },
  ];

  const parsed = parseTimelineEvents(raw);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0]?.group, 'REPRODUCTION');
  assert.equal(parsed[1]?.group, 'HEALTH');
  assert.equal(parsed[2]?.group, 'GROWTH');
  assert.equal(parsed[3]?.group, 'MOVEMENT');
});

test('buildPhaseBar creates pipeline markers for a bred/pregnant cow', () => {
  const bar = buildPhaseBar({
    today: '2026-11-22',
    dim: 120,
    lastBreeding: '2026-09-01',
    expectedCalvingDate: '2027-06-10',
    pregnant: true,
  });

  assert.ok(bar);
  assert.ok(bar.markers.length >= 4);
  const keys = bar.markers.map((m) => m.key);
  assert.ok(keys.includes('calved'));
  assert.ok(keys.includes('vwp'));
  assert.ok(keys.includes('bred'));
  assert.ok(keys.includes('check'));
  assert.ok(keys.includes('due'));
});

test('milkFigures computes today, 7d average and week total', () => {
  const records = [
    { date: '2026-11-16', total_l: 12 },
    { date: '2026-11-17', total_l: 13 },
    { date: '2026-11-18', total_l: 14 },
    { date: '2026-11-19', total_l: 13 },
    { date: '2026-11-20', total_l: 15 },
    { date: '2026-11-21', total_l: 14 },
    { date: '2026-11-22', total_l: 16 },
  ];

  const fig = milkFigures(records, '2026-11-22');
  assert.equal(fig.today, 16);
  assert.equal(fig.weekTotal, 97);
  assert.equal(fig.hasData, true);
  assert.equal(fig.series.length, 7);
  assert.deepEqual(fig.series, [12, 13, 14, 13, 15, 14, 16]);
  assert.deepEqual(fig.days, [
    { date: '2026-11-16', totalL: 12 },
    { date: '2026-11-17', totalL: 13 },
    { date: '2026-11-18', totalL: 14 },
    { date: '2026-11-19', totalL: 13 },
    { date: '2026-11-20', totalL: 15 },
    { date: '2026-11-21', totalL: 14 },
    { date: '2026-11-22', totalL: 16 },
  ]);
});

test('milkFigures handles full ISO timestamps matching today and calculates week metrics', () => {
  const records = [
    { date: '2026-11-20T00:00:00.000Z', total_l: 10 },
    { date: '2026-11-22T00:00:00.000Z', total_l: 12 },
    { date: '2026-11-23T08:30:00.000Z', total_l: 15 },
  ];

  const fig = milkFigures(records, '2026-11-23');
  assert.equal(fig.today, 15);
  assert.equal(fig.weekTotal, 37);
  assert.equal(fig.hasData, true);
  assert.equal(fig.series.length, 7);
  // Last 7 days: Nov 17..Nov 23
  // Nov 17: 0, Nov 18: 0, Nov 19: 0, Nov 20: 10, Nov 21: 0, Nov 22: 12, Nov 23: 15
  assert.deepEqual(fig.series, [0, 0, 0, 10, 0, 12, 15]);
});

test('milkFigures handles single-day entry for today with 6 leading zeros', () => {
  const records = [{ date: '2026-11-23', total_l: 14.5 }];
  const fig = milkFigures(records, '2026-11-23');
  assert.equal(fig.today, 14.5);
  assert.equal(fig.weekTotal, 14.5);
  assert.equal(fig.hasData, true);
  assert.equal(fig.series.length, 7);
  assert.deepEqual(fig.series, [0, 0, 0, 0, 0, 0, 14.5]);
});

test('milkFigures handles zero records with 7 zeros and null today', () => {
  const fig = milkFigures([], '2026-11-23');
  assert.equal(fig.today, null);
  assert.equal(fig.weekTotal, 0);
  assert.equal(fig.hasData, false);
  assert.equal(fig.series.length, 7);
  assert.deepEqual(fig.series, [0, 0, 0, 0, 0, 0, 0]);
});

test('weightTrend calculates 30-day delta and overview cards applicability', () => {
  const history = [
    { date: '2026-10-20', weight_kg: 400 },
    { date: '2026-11-20', weight_kg: 412 },
  ];
  const trend = weightTrend(history, '2026-11-22');
  assert.equal(trend.delta30, 12);

  const cowCards = overviewCards({ gender: 'FEMALE', animalCategory: 'COW', productionStatus: 'MILKING' });
  assert.equal(cowCards.reproduction, true);
  assert.equal(cowCards.milk, true);

  const bullCards = overviewCards({ gender: 'MALE', animalCategory: 'BULL', productionStatus: null });
  assert.equal(bullCards.reproduction, false);
  assert.equal(bullCards.milk, false);
});

test('parseUpcomingEvents parses task lists and calvingsShown works', () => {
  const raw = {
    events: [
      { id: 'up-1', kind: 'VACCINATION', title: 'FMD Dose 2', urgency: 'HIGH', actionable: true, daysUntil: 3 },
    ],
  };
  const parsed = parseUpcomingEvents(raw);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.title, 'FMD Dose 2');
  assert.equal(calvingsShown(null, 100), 1);
  assert.equal(calvingsShown(3, null), 3);
});

test('parseTimelineEvents parses detail, payload fallback, data, provenance, sourceEventId, findings, and createdAt', () => {
  const raw = {
    items: [
      {
        id: 'ev-det',
        type: 'SERVICE',
        eventAt: '2026-10-15T09:30:00.000Z',
        provenance: 'HISTORICAL',
        sourceEventId: 'src-1',
        findings: 'Normal cervix',
        createdAt: '2026-10-15T10:00:00.000Z',
        detail: { method: 'AI', sireName: 'Bahadur' },
        data: { strawCode: 'ST-42' },
        payload: { legacy: true },
      },
      {
        id: 'ev-fb',
        type: 'HEAT',
        eventAt: '2026-10-14T07:00:00.000Z',
        provenance: 'RECORDED',
        payload: { signs: 'Standing heat' },
      },
    ],
  };

  const parsed = parseTimelineEvents(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]?.provenance, 'HISTORICAL');
  assert.equal(parsed[0]?.sourceEventId, 'src-1');
  assert.equal(parsed[0]?.findings, 'Normal cervix');
  assert.equal(parsed[0]?.createdAt, '2026-10-15T10:00:00.000Z');
  assert.deepEqual(parsed[0]?.detail, { method: 'AI', sireName: 'Bahadur' });
  assert.deepEqual(parsed[0]?.data, { strawCode: 'ST-42' });

  assert.equal(parsed[1]?.provenance, 'RECORDED');
  assert.deepEqual(parsed[1]?.detail, { signs: 'Standing heat' });
  assert.equal(parsed[1]?.data, null);
  assert.equal(parsed[1]?.sourceEventId, null);
});

test('buildReproductionTimeline excludes VOIDED and non-REPRODUCTION events, deduplicates milestones, and sorts chronologically', () => {
  const events = parseTimelineEvents([
    { id: 'ev-void', type: 'HEAT', eventAt: '2026-08-10T08:00:00.000Z', status: 'VOIDED' },
    { id: 'ev-vax', type: 'VACCINATION', eventAt: '2026-08-12T08:00:00.000Z', status: 'ACTIVE' },
    { id: 'ev-calv', type: 'CALVING', eventAt: '2026-07-25T06:00:00.000Z', status: 'ACTIVE' },
    { id: 'ev-heat', type: 'HEAT', eventAt: '2026-09-01T07:00:00.000Z', status: 'ACTIVE' },
    { id: 'ev-srv', type: 'SERVICE', eventAt: '2026-09-01T14:00:00.000Z', status: 'ACTIVE' },
    { id: 'ev-pd', type: 'PREG_CHECK', eventAt: '2026-10-08T10:00:00.000Z', status: 'ACTIVE' },
  ]);

  // today = 2026-11-22, dim = 120 => calvingDate = 2026-07-25 (matches ev-calv)
  // lastBreeding = 2026-09-01 (matches ev-srv)
  // ev-pd on 2026-10-08 >= 2026-09-01 => skips projected 'check' milestone
  const nodes = buildReproductionTimeline({
    today: '2026-11-22',
    dim: 120,
    lastBreeding: '2026-09-01',
    expectedCalvingDate: '2027-06-11',
    pregnant: true,
    events,
  });

  const ids = nodes.map((n) => (n.kind === 'event' ? n.event.id : `milestone:${n.phaseKey}`));
  assert.deepEqual(ids, [
    'ev-calv',
    'ev-heat',
    'ev-srv',
    'milestone:vwp',
    'ev-pd',
    'milestone:due',
  ]);
  assert.equal(ids.includes('ev-void'), false);
  assert.equal(ids.includes('ev-vax'), false);
  assert.equal(ids.includes('milestone:calved'), false);
  assert.equal(ids.includes('milestone:bred'), false);
  assert.equal(ids.includes('milestone:check'), false);
});

test('buildReproductionTimeline keeps calved, bred, and check milestones when matching recorded events are absent', () => {
  const nodes = buildReproductionTimeline({
    today: '2026-11-22',
    dim: 120,
    lastBreeding: '2026-11-10',
    expectedCalvingDate: null,
    pregnant: false,
    events: [],
  });

  const phaseKeys = nodes
    .filter((n) => n.kind === 'milestone')
    .map((n) => n.phaseKey);
  assert.deepEqual(phaseKeys, ['calved', 'vwp', 'bred', 'check', 'due']);
});

test('buildReproductionTimeline tie-breaks recorded event before milestone on the same date and handles empty state', () => {
  const sameDayEvents = parseTimelineEvents([
    { id: 'ev-dry', type: 'DRY_OFF', eventAt: '2026-09-23T09:00:00.000Z', status: 'ACTIVE' },
  ]);
  const nodes = buildReproductionTimeline({
    today: '2026-11-22',
    dim: 120, // calvingDate = 2026-07-25, vwp (60d) = 2026-09-23
    lastBreeding: null,
    expectedCalvingDate: null,
    pregnant: false,
    events: sameDayEvents,
  });

  const sept23 = nodes.filter((n) => n.date === '2026-09-23');
  assert.equal(sept23.length, 2);
  assert.equal(sept23[0]?.kind, 'event');
  assert.equal(sept23[1]?.kind, 'milestone');

  const empty = buildReproductionTimeline({
    today: '2026-11-22',
    dim: null,
    lastBreeding: null,
    expectedCalvingDate: null,
    pregnant: false,
    events: [],
  });
  assert.deepEqual(empty, []);
});

test('parseTimelineEvents parses array findings (strings and objects) and returns null for empty arrays', () => {
  const parsed = parseTimelineEvents([
    {
      id: 'ev-arr-1',
      type: 'PREG_CHECK',
      eventAt: '2026-10-15T10:00:00.000Z',
      findings: ['CL present on right ovary', { message: '60-day fetus palpable' }, { label: 'Normal tone' }, { title: 'No discharge' }, '', null],
    },
    {
      id: 'ev-arr-empty',
      type: 'HEAT',
      eventAt: '2026-10-16T08:00:00.000Z',
      findings: ['', null, {}],
    },
  ]);

  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0]?.findings, [
    'CL present on right ovary',
    '60-day fetus palpable',
    'Normal tone',
    'No discharge',
  ]);
  assert.equal(parsed[1]?.findings, null);
});

test('parseUpcomingEvents reads labelParams.title, labelKey, and ref instead of Upcoming task', () => {
  const parsed = parseUpcomingEvents({
    events: [
      { kind: 'TASK', ref: 'TSK-009', labelKey: 'tasks.due', labelParams: { title: 'Dry-off check' }, daysUntil: 2 },
      { kind: 'TASK', ref: 'TSK-010', labelKey: 'upcoming.pdCheck', daysUntil: 5 },
      { kind: 'HEALTH', ref: 'TSK-011', daysUntil: 1 },
    ],
  });
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0]?.title, 'Dry-off check');
  assert.equal(parsed[0]?.id, 'TSK-009');
  assert.equal(parsed[1]?.title, 'upcoming.pdCheck');
  assert.equal(parsed[2]?.title, 'TSK-011');
});

test('parseCowTasks parses GET /tasks payload and pure task helpers work', () => {
  const raw = {
    items: [
      {
        id: 'task-1',
        reference: 'TSK-042',
        name: 'FMD Booster Dose',
        details: '[LACTATION_ALERT:DRY_OFF] Administer 2ml IM',
        category: 'HEALTHCARE',
        priority: 'HIGH',
        status: 'PENDING',
        displayStatus: 'overdue',
        dueAt: '2026-11-29T09:00:00.000Z',
        overdueByHours: 48,
        assignedToId: 'u-1',
        assignedTo: { id: 'u-1', name: 'Rahim Uddin' },
        recurring: true,
        recurrenceType: 'MONTHLY',
        relatedCattleId: 'c-1',
        cattleIds: [],
        relatedCattle: { id: 'c-1', tagNumber: 'BD-101', name: 'Lakshmi' },
        cattleTags: [],
        history: [
          { id: 'h-1', action: 'CREATED', actorId: 'u-2', actorName: 'Owner', note: null, createdAt: '2026-11-20T08:00:00.000Z' },
        ],
      },
    ],
  };

  const tasks = parseCowTasks(raw);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0]?.reference, 'TSK-042');
  assert.equal(tasks[0]?.category, 'HEALTHCARE');
  assert.equal(tasks[0]?.displayStatus, 'overdue');
  assert.equal(tasks[0]?.assignedTo?.name, 'Rahim Uddin');
  assert.equal(tasks[0]?.history.length, 1);
  assert.equal(cleanTaskDetails(tasks[0]?.details ?? null), 'Administer 2ml IM');
  assert.equal(userInitials('Rahim Uddin'), 'RU');
  assert.equal(taskDueDayDiff('2026-12-02T09:00:00.000Z', '2026-12-01'), 1);
  assert.equal(taskDueDayDiff('2026-11-29T09:00:00.000Z', '2026-12-01'), -2);
  assert.equal(taskDueDayDiff('2026-12-01T09:00:00.000Z', '2026-12-01'), 0);
});

test('parseFeedRequirementDetail preserves all 16 nutrients, breakdown, and manual state', () => {
  const fullProfile = {
    dm_kg: 15,
    me_mj: 150,
    ne_mcal: 24,
    energy_density_mj_per_kg_dm: 10,
    cp_kg: 2.25,
    cp_pct_of_dm: 15,
    rdp_pct: 64,
    rup_pct: 36,
    ndf_kg: 4.5,
    ndf_max_kg: 5.5,
    adf_kg: 3.1,
    fat_kg: 0.6,
    tdn_kg: 10.2,
    calcium_kg: 0.09,
    phosphorus_kg: 0.05,
    ca_p_ratio_target: 1.8,
    breakdown: {
      dm: { lactation: 12, pregnancy: 1, heiferGrowth: 0, bcsAdjustment: 2 },
      me: { maintenance: 50, milk: 90, pregnancy: 10, heiferGrowth: 0 },
      cp: { maintenance: 0.6, milk: 1.45, pregnancy: 0.2, heiferGrowth: 0 },
    },
  };

  const detail = parseFeedRequirementDetail({
    active: {
      id: 'ov-1',
      cattle_id: 'c-1',
      dm_kg: 16,
      cp_kg: 2.5,
      me_mj: 160,
      ndf_kg: 4.8,
      ndf_max_kg: 5.8,
      adf_kg: 3.2,
      fat_kg: 0.65,
      tdn_kg: 10.5,
      calcium_kg: 0.1,
      phosphorus_kg: 0.05,
      rdp_pct: 65,
      rup_pct: 35,
      note: 'High yielder',
      dynamic_snapshot: { dm_kg: 15, cp_kg: 2.25, me_mj: 150, animal_type: 'LACTATING' },
      effective_from: '2026-11-20T00:00:00.000Z',
      effective_to: null,
      end_reason: null,
      set_by: 'u-1',
      set_by_name: 'Karim',
      ended_by: null,
      ended_by_name: null,
    },
    resolved: {
      cattle_id: 'c-1',
      source: 'MANUAL',
      inputs: { weight_kg: 480 },
      requirements: { ...fullProfile, dm_kg: 16, cp_kg: 2.5, me_mj: 160 },
      dynamic_requirements: fullProfile,
      manual: {
        override_id: 'ov-1',
        set_at: '2026-11-20T00:00:00.000Z',
        set_by: 'u-1',
        note: 'High yielder',
        stale: true,
        drift: { dm_pct: 12, cp_pct: 8, me_pct: 5 },
        animal_type_changed: false,
      },
    },
    calculated: fullProfile,
    last: null,
  });

  assert.ok(detail);
  assert.equal(detail.resolved.source, 'MANUAL');
  assert.equal(detail.resolved.inputs.weight_kg, 480);
  assert.equal(detail.resolved.requirements.dm_kg, 16);
  assert.equal(detail.calculated.ndf_kg, 4.5);
  assert.equal(detail.calculated.ca_p_ratio_target, 1.8);
  assert.equal(detail.calculated.breakdown?.dm.lactation, 12);
  assert.equal(detail.active?.set_by_name, 'Karim');
  assert.equal(detail.resolved.manual?.stale, true);
  assert.equal(detail.resolved.manual?.drift.dm_pct, 12);
});

test('parseCattleFeedProgram, parseResolvedRation, and parseDmiComparison parse feeding cards', () => {
  const program = parseCattleFeedProgram({
    program: {
      assignment_id: 'a-1',
      plan_id: 'p-1',
      plan_name: 'Early Lactation Plan',
      kind: 'CUSTOM',
      via: 'GROUP',
      group_id: 'g-1',
      conflict: true,
      lines: [
        { line_id: 'l-1', line_type: 'INGREDIENT', name: 'Napier Grass', kg_per_day: 25, stock_ok: true },
        { line_id: 'l-2', line_type: 'CONCENTRATE', name: 'Dairy Mix', kg_per_day: 6.5, stock_ok: false },
      ],
    },
  });
  assert.ok(program);
  assert.equal(program.plan_name, 'Early Lactation Plan');
  assert.equal(program.via, 'GROUP');
  assert.equal(program.conflict, true);
  assert.equal(program.lines.length, 2);
  assert.equal(program.lines[1]?.stock_ok, false);

  const ration = parseResolvedRation({
    match_level: 'INDIVIDUAL',
    concentration: { id: 'conc-1', name: 'High Yield TMR', totals: { total_cost_tk: 420.5 } },
  });
  assert.ok(ration);
  assert.equal(ration.match_level, 'INDIVIDUAL');
  assert.equal(ration.concentration?.name, 'High Yield TMR');
  assert.equal(ration.concentration?.total_cost_tk, 420.5);

  const dmi = parseDmiComparison({
    expected_dmi_kg: 15.2,
    actual_dmi_kg: 13.1,
    delta_pct: -13.8,
    match_level: 'HERD',
  });
  assert.ok(dmi);
  assert.equal(dmi.expected_dmi_kg, 15.2);
  assert.equal(dmi.actual_dmi_kg, 13.1);
  assert.equal(dmi.delta_pct, -13.8);
});

test('parseFeedIntakeTrend parses snake_case response and handles invalid payloads', () => {
  assert.equal(parseFeedIntakeTrend(null), null);
  assert.equal(parseFeedIntakeTrend({ days: 7, points: [] }), null);

  const parsed = parseFeedIntakeTrend({
    cattle_id: 'c-1',
    days: 7,
    expected_dm_kg: 14.5,
    points: [
      {
        date: '2026-11-25T00:00:00.000Z',
        offered_kg: 28,
        refusal_kg: 2,
        net_as_fed_kg: 26,
        actual_dm_kg: 13.2,
        is_logged: true,
      },
      {
        date: '2026-11-26',
        offered_kg: null,
        refusal_kg: null,
        net_as_fed_kg: null,
        actual_dm_kg: null,
        is_logged: false,
      },
    ],
  });

  assert.ok(parsed);
  assert.equal(parsed.cattleId, 'c-1');
  assert.equal(parsed.days, 7);
  assert.equal(parsed.expectedDmKg, 14.5);
  assert.equal(parsed.points.length, 2);
  assert.deepEqual(parsed.points[0], {
    date: '2026-11-25',
    offeredKg: 28,
    refusalKg: 2,
    netAsFedKg: 26,
    actualDmKg: 13.2,
    isLogged: true,
  });
  assert.equal(parsed.points[1]?.isLogged, false);
  assert.equal(parsed.points[1]?.actualDmKg, null);
});

test('feedIntakeSummary averages only isLogged === true days and never treats unlogged days as 0', () => {
  const trend = parseFeedIntakeTrend({
    cattle_id: 'c-1',
    days: 7,
    expected_dm_kg: 14,
    points: [
      { date: '2026-11-25', offered_kg: 20, refusal_kg: 0, net_as_fed_kg: 20, actual_dm_kg: 10, is_logged: true },
      { date: '2026-11-26', offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
      { date: '2026-11-27', offered_kg: 30, refusal_kg: 0, net_as_fed_kg: 30, actual_dm_kg: 14, is_logged: true },
      { date: '2026-11-28', offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
    ],
  });

  // Today is unlogged: todayDmKg is null, avg7dDmKg = (10 + 14) / 2 = 12 (not 24 / 4 = 6)
  const summaryUnloggedToday = feedIntakeSummary(trend, '2026-11-28');
  assert.equal(summaryUnloggedToday.hasData, true);
  assert.equal(summaryUnloggedToday.todayDmKg, null);
  assert.equal(summaryUnloggedToday.avg7dDmKg, 12);
  assert.equal(summaryUnloggedToday.todayNetAsFedKg, null);
  assert.equal(summaryUnloggedToday.avg7dNetAsFedKg, 25);

  // Today is logged: todayDmKg = 14
  const summaryLoggedToday = feedIntakeSummary(trend, '2026-11-27');
  assert.equal(summaryLoggedToday.hasData, true);
  assert.equal(summaryLoggedToday.todayDmKg, 14);
  assert.equal(summaryLoggedToday.avg7dDmKg, 12);

  // Empty / all unlogged -> hasData is false
  const emptyTrend = parseFeedIntakeTrend({
    cattle_id: 'c-1',
    days: 7,
    expected_dm_kg: 14,
    points: [
      { date: '2026-11-28', offered_kg: null, refusal_kg: null, net_as_fed_kg: null, actual_dm_kg: null, is_logged: false },
    ],
  });
  assert.equal(feedIntakeSummary(emptyTrend, '2026-11-28').hasData, false);
});

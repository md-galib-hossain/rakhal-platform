import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseCheckout,
  parsePlans,
  parseSubscription,
  planAction,
  startIndex,
  yearlySaving,
  type Subscription, daysLeft } from '../src/subscription/subscription-model.ts';

const plans = parsePlans([
  { id: 'pro', name: 'Pro', monthly_price: 2500, yearly_price: 25000, limits: { max_cattle: null, max_farm_members: null }, features: ['reports.generate'] },
  { id: 'free', name: 'Free', monthly_price: 0, yearly_price: 0, limits: { max_cattle: 20, max_farm_members: 2 }, features: [] },
  { id: 'starter', name: 'Starter', monthly_price: '1000', yearly_price: '10000', limits: { max_cattle: 100, max_farm_members: 5 }, features: [] },
])!;
const [free, starter, pro] = [plans[0]!, plans[1]!, plans[2]!];

const sub = (status: string, planId: string | null): Subscription => parseSubscription({ status, plan_id: planId })!;

test('plans are ordered by price and take string decimals', () => {
  assert.deepEqual(plans.map((p) => p.id), ['free', 'starter', 'pro']);
  assert.equal(starter.monthlyPrice, 1000);
  assert.equal(yearlySaving(starter), 17);
  assert.equal(yearlySaving(free), 0);
});

test('an active plan renews, upgrades by payment and downgrades by schedule', () => {
  const active = sub('ACTIVE', 'starter');
  assert.equal(planAction(starter, active, plans), 'renew');
  assert.equal(planAction(pro, active, plans), 'pay');
  assert.equal(planAction(free, active, plans), 'schedule');
  assert.equal(planAction(starter, sub('ACTIVE', 'pro'), plans), 'schedule');
});

test('a trial or lapsed farm never schedules: the server only schedules on an ACTIVE plan', () => {
  assert.equal(planAction(starter, sub('TRIALING', 'starter'), plans), 'pay');
  assert.equal(planAction(free, sub('TRIALING', 'starter'), plans), 'activate');
  assert.equal(planAction(starter, sub('PAST_DUE', 'pro'), plans), 'pay');
  assert.equal(planAction(free, sub('EXPIRED', 'starter'), plans), 'activate');
  assert.equal(planAction(free, sub('ACTIVE', 'free'), plans), 'none');
});

test('the row opens on the farm plan, else the first paid plan', () => {
  assert.equal(startIndex(plans, sub('ACTIVE', 'pro')), 2);
  assert.equal(startIndex(plans, sub('NONE', null)), 1);
});

test('checkout outcomes: redirect, no gateway, free', () => {
  const invoice = { id: 'i1', total: 1000, status: 'PENDING' };
  assert.equal(parseCheckout({ invoice, checkout: { redirect_url: 'https://pay.test/x' } })?.redirectUrl, 'https://pay.test/x');
  assert.equal(parseCheckout({ invoice, checkout: { provider_configured: false } })?.gatewayReady, false);
  assert.equal(parseCheckout({ invoice: { ...invoice, status: 'PAID' }, checkout: null })?.invoiceStatus, 'PAID');
  assert.equal(parseCheckout({ invoice, checkout: null, idempotent: true })?.replayed, true);
  assert.equal(parseCheckout({}), null);
});

test('days left counts a part day and never goes below zero', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  assert.equal(daysLeft('2026-12-28T00:00:00Z', now), 1);
  assert.equal(daysLeft('2027-01-06T12:00:00Z', now), 10);
  assert.equal(daysLeft('2026-12-01T00:00:00Z', now), 0);
  assert.equal(daysLeft('not a date', now), 0);
});

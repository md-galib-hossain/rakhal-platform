import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  SELL_KINDS,
  animalPath,
  buildAnimalBody,
  buildBuyerBody,
  emptyBuyer,
  milkTotal,
  validateBuyer,
  buildIncomeBody,
  buildManureBody,
  buildMilkBody,
  buildStockBody,
  emptyAnimal,
  emptyIncome,
  emptyManure,
  emptyMilk,
  emptyStock,
  hasErrors,
  parseBuyerOptions,
  parseCategoryOptions,
  sellKindsFor,
  stockTotal,
  stockTypeOf,
  validateAnimal,
  validateIncome,
  validateManure,
  validateMilk,
  validateStock,
} from '../src/sales/sell/sell-model.ts';

const TODAY = '2026-12-23';

test('sell types follow permissions: milk and income need finance.create, the rest sales.create', () => {
  const only = (p: string[]) => sellKindsFor((x) => p.includes(x));
  assert.deepEqual(only(['sales.create']), ['manure', 'stock', 'animal']);
  assert.deepEqual(only(['finance.create']), ['milk', 'income']);
  assert.deepEqual(only([]), []);
  assert.deepEqual(only(['sales.create', 'finance.create']), ['milk', 'manure', 'stock', 'animal', 'income']);
});

test('manure: total required, optional quantity must be positive, received cannot exceed total, no future date', () => {
  const d = emptyManure(TODAY);
  assert.equal(validateManure(d, TODAY).total, 'sales.err.total');
  const ok = { ...d, total: 800 };
  assert.equal(hasErrors(validateManure(ok, TODAY)), false);
  assert.equal(validateManure({ ...ok, quantity: 0 }, TODAY).quantity, 'sales.err.quantity');
  assert.equal(validateManure({ ...ok, paid: { ...ok.paid, received: 900 } }, TODAY).received, 'sales.err.receivedOver');
  assert.equal(validateManure({ ...ok, paid: { ...ok.paid, date: '2026-12-24' } }, TODAY).date, 'sales.err.dateFuture');
  assert.deepEqual(buildManureBody(ok), { totalAmount: 800, saleDate: '2026-12-23T00:00:00.000Z' });
  const full = buildManureBody({ ...ok, quantity: 2, notes: ' load ', paid: { received: 500, method: 'MFS', date: TODAY } });
  assert.deepEqual(full, { totalAmount: 800, saleDate: '2026-12-23T00:00:00.000Z', amountReceived: 500, paymentMethod: 'MFS', quantity: 2, notes: 'load' });
});

test('a zero or empty received amount sends no payment fields', () => {
  const d = { ...emptyManure(TODAY), total: 100 };
  assert.equal('amountReceived' in buildManureBody({ ...d, paid: { ...d.paid, received: 0 } }), false);
  assert.equal('paymentMethod' in buildManureBody(d), false);
});

test('stock: item, quantity and price required; total = qty x price - discount; FEED goes out as FEED_ITEM', () => {
  const d = emptyStock(TODAY);
  const e = validateStock(d, TODAY);
  assert.equal(e.item, 'sales.err.item');
  assert.equal(e.quantity, 'sales.err.quantity');
  assert.equal(e.unitPrice, 'sales.err.price');
  const ok = { ...d, itemId: 'i1', itemName: 'Bran', unit: 'kg', quantity: 10, unitPrice: 30, discount: 20 };
  assert.equal(stockTotal(ok), 280);
  assert.equal(hasErrors(validateStock(ok, TODAY)), false);
  assert.equal(validateStock({ ...ok, discount: 400 }, TODAY).discount, 'sales.err.discount');
  assert.equal(validateStock({ ...ok, paid: { ...ok.paid, received: 281 } }, TODAY).received, 'sales.err.receivedOver');
  assert.equal(stockTotal({ quantity: null, unitPrice: 5, discount: null }), 0);
  assert.equal(stockTypeOf('FEED'), 'FEED_ITEM');
  assert.equal(stockTypeOf('MEDICINE'), 'MEDICINE');
  assert.deepEqual(buildStockBody(ok), { itemType: 'FEED_ITEM', itemId: 'i1', quantity: 10, unitPrice: 30, saleDate: '2026-12-23T00:00:00.000Z', discountAmount: 20 });
});

test('animal: the cow goes in the path, never the body; a registered buyer wins over a typed name', () => {
  const d = emptyAnimal(TODAY);
  assert.equal(validateAnimal(d, TODAY).animal, 'sales.err.animal');
  assert.equal(validateAnimal(d, TODAY).price, 'sales.err.price');
  const ok = { ...d, cattleId: 'c9', cattleLabel: 'T-9', price: 90000 };
  assert.equal(hasErrors(validateAnimal(ok, TODAY)), false);
  assert.equal(animalPath(ok), '/sales/animal/c9');
  const body = buildAnimalBody({ ...ok, buyerId: 'b1', buyerName: 'Karim' });
  assert.equal(body.buyerId, 'b1');
  assert.equal('buyerName' in body, false);
  assert.equal('cattleId' in body, false);
  assert.equal(buildAnimalBody({ ...ok, buyerName: ' Rahim ' }).buyerName, 'Rahim');
  assert.equal(validateAnimal({ ...ok, paid: { ...ok.paid, received: 90001 } }, TODAY).received, 'sales.err.receivedOver');
});

test('milk dispatch: buyer, litres and price required; received cannot exceed litres x price', () => {
  const d = emptyMilk(TODAY);
  assert.equal(validateMilk(d, TODAY).buyer, 'sales.err.buyer');
  assert.equal(validateMilk(d, TODAY).litres, 'sales.err.litres');
  const ok = { ...d, buyerId: 'b1', litres: 100, rate: 60 };
  assert.equal(validateMilk(d, TODAY).rate, 'sales.err.rate');
  assert.equal(milkTotal(ok), 6000);
  assert.equal(milkTotal({ ...ok, litresReceived: 98 }), 5880);
  assert.equal(hasErrors(validateMilk(ok, TODAY)), false);
  assert.equal(validateMilk({ ...ok, paid: { ...ok.paid, received: 6001 } }, TODAY).received, 'sales.err.receivedOver');
  assert.equal(validateMilk({ ...ok, paid: { ...ok.paid, received: -1 } }, TODAY).received, 'sales.err.received');
  assert.deepEqual(buildMilkBody(ok), { buyerId: 'b1', dispatchedAt: '2026-12-23T00:00:00.000Z', volumeDispatchedL: 100, pricePerLitre: 60 });
  const full = buildMilkBody({ ...ok, litresReceived: 98, driver: ' Rahim ', reference: 'R1', paid: { received: 300, method: 'CASH', date: TODAY } });
  assert.deepEqual(full, { buyerId: 'b1', dispatchedAt: '2026-12-23T00:00:00.000Z', volumeDispatchedL: 100, amountReceived: 300, paymentMethod: 'CASH', pricePerLitre: 60, volumeReceivedL: 98, driverName: 'Rahim', referenceNumber: 'R1' });
  // A reference without a payment means nothing and is not sent.
  assert.equal('referenceNumber' in buildMilkBody({ ...ok, reference: 'R1' }), false);
});

test('new buyer: name and a positive price per litre are required; blank phone is not sent', () => {
  const d = emptyBuyer('  ');
  assert.equal(validateBuyer(d).name, 'sales.err.buyerName');
  assert.equal(validateBuyer(d).rate, 'sales.err.rate');
  const ok = { ...emptyBuyer(' Karim '), rate: 62.5 };
  assert.equal(hasErrors(validateBuyer(ok)), false);
  assert.deepEqual(buildBuyerBody(ok), { name: 'Karim', buyerType: 'LOCAL_TRADER', basePricePerLitre: 62.5 });
  assert.equal(parseBuyerOptions([{ id: 'b1', name: 'A', basePricePerLitre: 62.5 }])[0]!.rate, 62.5);
});

test('other income: category and a positive amount, plain date', () => {
  const d = emptyIncome(TODAY);
  assert.equal(validateIncome(d, TODAY).category, 'sales.err.category');
  assert.equal(validateIncome(d, TODAY).amount, 'sales.err.total');
  const ok = { ...d, categoryId: 'k1', categoryName: 'Subsidy', amount: 5000 };
  assert.equal(hasErrors(validateIncome(ok, TODAY)), false);
  assert.deepEqual(buildIncomeBody(ok), { categoryId: 'k1', amount: 5000, date: TODAY });
  assert.deepEqual(buildIncomeBody({ ...ok, description: ' grant ' }), { categoryId: 'k1', amount: 5000, date: TODAY, description: 'grant' });
});

test('picker payloads: buyers and categories parse, junk is dropped', () => {
  assert.deepEqual(parseBuyerOptions([{ id: 'b1', name: 'Milk Vita', phone: '017' }, { id: 'b2', name: 'X', phone: null }, { name: 'no id' }, 5]), [
    { id: 'b1', name: 'Milk Vita', phone: '017', rate: null },
    { id: 'b2', name: 'X', phone: null, rate: null },
  ]);
  assert.deepEqual(parseBuyerOptions(null), []);
  assert.deepEqual(parseCategoryOptions([{ id: 'k1', name: 'Subsidy', isSystem: false }, { id: 2 }, { id: 'k3', name: 'Old', isActive: false }]), [{ id: 'k1', name: 'Subsidy' }]);
});

test('every sell key exists in English and Bangla', () => {
  for (const k of SELL_KINDS) {
    for (const key of [k.labelKey, k.hintKey]) {
      assert.ok(messages.en[key], `en ${key}`);
      assert.ok(messages.bn[key], `bn ${key}`);
    }
  }
});

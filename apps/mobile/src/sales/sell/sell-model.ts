/**
 * Sell model (T-20261222-galib-16): pure TypeScript, no React, runs under `node --test`. Drafts, validation and request
 * bodies for the five things Sales can record: milk dispatch (`POST /milk/dispatch`), manure (`POST /sales/manure`),
 * stock item (`POST /sales/inventory`), animal (`POST /sales/animal/:cattleId`), other income (`POST /finance/income`).
 * `financialAccountId` is never sent: the server resolves the farm's account for the payment method. Online only.
 */
import type { MessageKey } from '../../i18n/messages.ts';
import { round2 } from '../../purchasing/purchasing-model.ts';
import type { PayMethod } from '../../purchasing/purchasing-model.ts';

export type SellKind = 'milk' | 'manure' | 'stock' | 'animal' | 'income';

export const SELL_KINDS: readonly { key: SellKind; labelKey: MessageKey; hintKey: MessageKey; permission: string }[] = [
  { key: 'milk', labelKey: 'sales.sell.milk', hintKey: 'sales.sell.milkHint', permission: 'finance.create' },
  { key: 'manure', labelKey: 'sales.sell.manure', hintKey: 'sales.sell.manureHint', permission: 'sales.create' },
  { key: 'stock', labelKey: 'sales.sell.stock', hintKey: 'sales.sell.stockHint', permission: 'sales.create' },
  { key: 'animal', labelKey: 'sales.sell.animal', hintKey: 'sales.sell.animalHint', permission: 'sales.create' },
  { key: 'income', labelKey: 'sales.sell.income', hintKey: 'sales.sell.incomeHint', permission: 'finance.create' },
];

/** The sell types an account may record, in display order. */
export function sellKindsFor(can: (permission: string) => boolean): SellKind[] {
  return SELL_KINDS.filter((k) => can(k.permission)).map((k) => k.key);
}

export interface PaidPart {
  /** What the buyer paid now; null = nothing (the rest stays on credit). */
  received: number | null;
  method: PayMethod;
  date: string;
}

export function emptyPaid(today: string, received: number | null = null): PaidPart {
  return { received, method: 'CASH', date: today };
}

export interface SellErrors {
  [field: string]: MessageKey | undefined;
}

export function hasErrors(e: SellErrors): boolean {
  return Object.values(e).some((v) => v !== undefined);
}

function dateError(date: string, today: string): MessageKey | undefined {
  if (!date) return 'sales.err.date';
  return date > today ? 'sales.err.dateFuture' : undefined;
}

/** Payment taken now must be positive when given and cannot exceed the total (when the total is known). */
function receivedError(received: number | null, total: number | null): MessageKey | undefined {
  if (received === null) return undefined;
  if (!(received >= 0)) return 'sales.err.received';
  if (total !== null && received > total + 0.004) return 'sales.err.receivedOver';
  return undefined;
}

function paidFields(paid: PaidPart): Record<string, unknown> {
  if (paid.received === null || paid.received <= 0) return {};
  return { amountReceived: paid.received, paymentMethod: paid.method };
}

function isoDay(date: string): string {
  return `${date}T00:00:00.000Z`;
}

/* ------------------------------------------------------------------ manure */

export interface ManureDraft {
  total: number | null;
  quantity: number | null;
  notes: string;
  paid: PaidPart;
}

export function emptyManure(today: string): ManureDraft {
  return { total: null, quantity: null, notes: '', paid: emptyPaid(today) };
}

export function validateManure(d: ManureDraft, today: string): SellErrors {
  return {
    total: d.total === null || !(d.total > 0) ? 'sales.err.total' : undefined,
    quantity: d.quantity !== null && !(d.quantity > 0) ? 'sales.err.quantity' : undefined,
    received: receivedError(d.paid.received, d.total),
    date: dateError(d.paid.date, today),
  };
}

export function buildManureBody(d: ManureDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { totalAmount: d.total, saleDate: isoDay(d.paid.date), ...paidFields(d.paid) };
  if (d.quantity !== null) body.quantity = d.quantity;
  if (d.notes.trim()) body.notes = d.notes.trim();
  return body;
}

/* ------------------------------------------------------------------ stock item */

export type StockType = 'MEDICINE' | 'FEED_ITEM' | 'EQUIPMENT';
/** The inventory pickers speak FEED, the sale route speaks FEED_ITEM. */
export function stockTypeOf(kind: 'MEDICINE' | 'FEED' | 'EQUIPMENT'): StockType {
  return kind === 'FEED' ? 'FEED_ITEM' : kind;
}

export interface StockDraft {
  kind: 'MEDICINE' | 'FEED' | 'EQUIPMENT';
  itemId: string | null;
  itemName: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  /** Last known purchase cost per unit, shown beside the selling price. */
  costPrice: number | null;
  discount: number | null;
  notes: string;
  paid: PaidPart;
}

export function emptyStock(today: string): StockDraft {
  return { kind: 'FEED', itemId: null, itemName: '', unit: '', quantity: null, unitPrice: null, costPrice: null, discount: null, notes: '', paid: emptyPaid(today) };
}

export function stockTotal(d: Pick<StockDraft, 'quantity' | 'unitPrice' | 'discount'>): number {
  if (d.quantity === null || d.unitPrice === null) return 0;
  return Math.max(0, round2(d.quantity * d.unitPrice - (d.discount ?? 0)));
}

export function validateStock(d: StockDraft, today: string): SellErrors {
  const total = stockTotal(d);
  return {
    item: d.itemId === null ? 'sales.err.item' : undefined,
    quantity: d.quantity === null || !(d.quantity > 0) ? 'sales.err.quantity' : undefined,
    unitPrice: d.unitPrice === null || !(d.unitPrice >= 0) ? 'sales.err.price' : undefined,
    discount: d.discount !== null && (!(d.discount >= 0) || d.discount > (d.quantity ?? 0) * (d.unitPrice ?? 0) + 0.004) ? 'sales.err.discount' : undefined,
    received: receivedError(d.paid.received, total),
    date: dateError(d.paid.date, today),
  };
}

export function buildStockBody(d: StockDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    itemType: stockTypeOf(d.kind),
    itemId: d.itemId,
    quantity: d.quantity,
    unitPrice: d.unitPrice,
    saleDate: isoDay(d.paid.date),
    ...paidFields(d.paid),
  };
  if (d.discount !== null && d.discount > 0) body.discountAmount = d.discount;
  if (d.notes.trim()) body.notes = d.notes.trim();
  return body;
}

/* ------------------------------------------------------------------ animal */

export interface AnimalDraft {
  cattleId: string | null;
  cattleLabel: string;
  price: number | null;
  buyerId: string | null;
  buyerName: string;
  paid: PaidPart;
}

export function emptyAnimal(today: string): AnimalDraft {
  return { cattleId: null, cattleLabel: '', price: null, buyerId: null, buyerName: '', paid: emptyPaid(today) };
}

export function validateAnimal(d: AnimalDraft, today: string): SellErrors {
  return {
    animal: d.cattleId === null ? 'sales.err.animal' : undefined,
    price: d.price === null || !(d.price > 0) ? 'sales.err.price' : undefined,
    received: receivedError(d.paid.received, d.price),
    date: dateError(d.paid.date, today),
  };
}

/** The animal id goes in the path, never in the body. */
export function animalPath(d: Pick<AnimalDraft, 'cattleId'>): string {
  return `/sales/animal/${d.cattleId ?? ''}`;
}

export function buildAnimalBody(d: AnimalDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { salePrice: d.price, saleDate: isoDay(d.paid.date), ...paidFields(d.paid) };
  if (d.buyerId) body.buyerId = d.buyerId;
  else if (d.buyerName.trim()) body.buyerName = d.buyerName.trim();
  return body;
}

/* ------------------------------------------------------------------ milk dispatch */

export interface MilkDraft {
  buyerId: string | null;
  buyerName: string;
  litres: number | null;
  litresReceived: number | null;
  /** ৳ per litre for this sale: prefilled from the buyer, editable. */
  rate: number | null;
  /** The buyer's saved rate, shown under the field when this sale differs. */
  buyerRate: number | null;
  driver: string;
  reference: string;
  notes: string;
  paid: PaidPart;
}

export function emptyMilk(today: string): MilkDraft {
  return { buyerId: null, buyerName: '', litres: null, litresReceived: null, rate: null, buyerRate: null, driver: '', reference: '', notes: '', paid: emptyPaid(today) };
}

export function validateMilk(d: MilkDraft, today: string): SellErrors {
  return {
    buyer: d.buyerId === null ? 'sales.err.buyer' : undefined,
    litres: d.litres === null || !(d.litres > 0) ? 'sales.err.litres' : undefined,
    litresReceived: d.litresReceived !== null && !(d.litresReceived >= 0) ? 'sales.err.litres' : undefined,
    rate: d.rate === null || !(d.rate > 0) ? 'sales.err.rate' : undefined,
    received: receivedError(d.paid.received, d.rate !== null && d.rate > 0 && d.litres !== null ? milkTotal(d) : null),
    date: dateError(d.paid.date, today),
  };
}

/** What the server will charge without quality data: the litres the buyer received (else sent) at this sale's rate. */
export function milkTotal(d: Pick<MilkDraft, 'litres' | 'litresReceived' | 'rate'>): number {
  return round2((d.litresReceived ?? d.litres ?? 0) * (d.rate ?? 0));
}

/** Money with paisa only when there are some (a rate of 62.50 must not show as 63). */
export function rateText(money: (n: number, opts?: { fractionDigits?: number }) => string, rate: number): string {
  return money(rate, { fractionDigits: Number.isInteger(rate) ? 0 : 2 });
}

export function buildMilkBody(d: MilkDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { buyerId: d.buyerId, dispatchedAt: isoDay(d.paid.date), volumeDispatchedL: d.litres, ...paidFields(d.paid) };
  if (d.rate !== null) body.pricePerLitre = d.rate;
  if (d.litresReceived !== null) body.volumeReceivedL = d.litresReceived;
  if (d.driver.trim()) body.driverName = d.driver.trim();
  if (d.notes.trim()) body.notes = d.notes.trim();
  if (d.reference.trim() && body.amountReceived !== undefined) body.referenceNumber = d.reference.trim();
  return body;
}

/* ------------------------------------------------------------------ other income */

export interface IncomeDraft {
  categoryId: string | null;
  categoryName: string;
  amount: number | null;
  description: string;
  date: string;
}

export function emptyIncome(today: string): IncomeDraft {
  return { categoryId: null, categoryName: '', amount: null, description: '', date: today };
}

export function validateIncome(d: IncomeDraft, today: string): SellErrors {
  return {
    category: d.categoryId === null ? 'sales.err.category' : undefined,
    amount: d.amount === null || !(d.amount > 0) ? 'sales.err.total' : undefined,
    date: dateError(d.date, today),
  };
}

export function buildIncomeBody(d: IncomeDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { categoryId: d.categoryId, amount: d.amount, date: d.date };
  if (d.description.trim()) body.description = d.description.trim();
  return body;
}

/* ------------------------------------------------------------------ pickers' payloads */

export interface BuyerOption {
  id: string;
  name: string;
  phone: string | null;
  /** Saved price per litre. */
  rate: number | null;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseBuyerOptions(data: unknown): BuyerOption[] {
  return (Array.isArray(data) ? data : []).flatMap((raw): BuyerOption[] => {
    const r = rec(raw);
    if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return [];
    return [{ id: r.id, name: r.name, phone: typeof r.phone === 'string' && r.phone !== '' ? r.phone : null, rate: typeof r.basePricePerLitre === 'number' ? r.basePricePerLitre : null }];
  });
}

/* ------------------------------------------------------------------ new buyer */

export type BuyerType = 'DAIRY_COMPANY' | 'COOPERATIVE' | 'LOCAL_TRADER' | 'DIRECT_CONSUMER';
export const BUYER_TYPES: readonly { key: BuyerType; labelKey: MessageKey }[] = [
  { key: 'LOCAL_TRADER', labelKey: 'sales.buyer.typeTrader' },
  { key: 'DAIRY_COMPANY', labelKey: 'sales.buyer.typeCompany' },
  { key: 'COOPERATIVE', labelKey: 'sales.buyer.typeCooperative' },
  { key: 'DIRECT_CONSUMER', labelKey: 'sales.buyer.typeConsumer' },
];

export interface BuyerDraft {
  name: string;
  phone: string;
  type: BuyerType;
  rate: number | null;
}

export function emptyBuyer(name: string): BuyerDraft {
  return { name, phone: '', type: 'LOCAL_TRADER', rate: null };
}

export function validateBuyer(d: BuyerDraft): SellErrors {
  return {
    name: d.name.trim() === '' ? 'sales.err.buyerName' : undefined,
    rate: d.rate === null || !(d.rate > 0) ? 'sales.err.rate' : undefined,
  };
}

export function buildBuyerBody(d: BuyerDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { name: d.name.trim(), buyerType: d.type, basePricePerLitre: d.rate };
  if (d.phone.trim()) body.phone = d.phone.trim();
  return body;
}

export interface CategoryOption {
  id: string;
  name: string;
}

export function parseCategoryOptions(data: unknown): CategoryOption[] {
  return (Array.isArray(data) ? data : []).flatMap((raw): CategoryOption[] => {
    const r = rec(raw);
    if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return [];
    if (r.isActive === false) return [];
    return [{ id: r.id, name: r.name }];
  });
}

/**
 * Help & feedback, pure part (T-20261231-galib-07): the ticket shapes of `GET /feedback`, `GET /feedback/:id` and
 * `POST /feedback`, the timeline, and the draft rules. No React Native imports: `node --test` imports this file.
 */
import { parseInventoryPage, type InventoryPage } from '../inventory/inventory-model.ts';
import type { MessageKey } from '../i18n/messages.ts';

export const SUPPORT_CATEGORIES = ['BUG', 'FEATURE_REQUEST', 'QUESTION', 'BILLING', 'OTHER'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export type TicketStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED';

/** `CreateFeedbackDto` limits. */
export const MESSAGE_MIN = 3;
export const MESSAGE_MAX = 2000;
export const PAGE_SIZE = 20;

export interface Ticket {
  id: string;
  code: string;
  category: SupportCategory;
  message: string;
  status: TicketStatus;
  createdAt: string;
}

export interface TicketUpdate {
  status: TicketStatus;
  /** The team's reply, when there is one. */
  message: string | null;
  createdAt: string;
}

export interface Screenshot {
  url: string;
  width: number | null;
  height: number | null;
}

export interface TicketDetail extends Ticket {
  screenshot: Screenshot | null;
  /** Oldest first, as the API sends them. */
  updates: TicketUpdate[];
}

const CATEGORY_KEYS: Record<SupportCategory, MessageKey> = {
  BUG: 'support.category.bug',
  FEATURE_REQUEST: 'support.category.featureRequest',
  QUESTION: 'support.category.question',
  BILLING: 'support.category.billing',
  OTHER: 'support.category.other',
};

const STATUS_KEYS: Record<TicketStatus, MessageKey> = {
  OPEN: 'support.status.open',
  IN_REVIEW: 'support.status.inReview',
  RESOLVED: 'support.status.resolved',
  CLOSED: 'support.status.closed',
};

const STATUS_TONES = { OPEN: 'info', IN_REVIEW: 'warning', RESOLVED: 'success', CLOSED: 'neutral' } as const;

export const categoryKey = (category: SupportCategory): MessageKey => CATEGORY_KEYS[category];
export const statusKey = (status: TicketStatus): MessageKey => STATUS_KEYS[status];
export const statusTone = (status: TicketStatus) => STATUS_TONES[status];

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);

function toStatus(value: unknown): TicketStatus {
  return typeof value === 'string' && Object.hasOwn(STATUS_KEYS, value) ? (value as TicketStatus) : 'OPEN';
}

export function toTicket(raw: unknown): Ticket | null {
  const row = record(raw);
  if (!row || !str(row.id) || !str(row.ticket_code)) return null;
  const category = str(row.category);
  return {
    id: str(row.id),
    code: str(row.ticket_code),
    category: Object.hasOwn(CATEGORY_KEYS, category) ? (category as SupportCategory) : 'OTHER',
    message: str(row.message),
    status: toStatus(row.status),
    createdAt: str(row.created_at),
  };
}

export function parseTicketPage(data: unknown, meta: unknown): InventoryPage<Ticket> {
  return parseInventoryPage(data, meta, toTicket);
}

export function parseTicketDetail(data: unknown): TicketDetail | null {
  const row = record(data);
  const ticket = toTicket(data);
  if (!row || !ticket) return null;
  const shot = record(row.screenshot);
  const url = str(shot?.full_url) || str(shot?.thumb_url);
  const updates = Array.isArray(row.updates) ? row.updates : [];
  return {
    ...ticket,
    screenshot: url ? { url, width: num(shot?.width), height: num(shot?.height) } : null,
    updates: updates.flatMap((u) => {
      const item = record(u);
      if (!item) return [];
      return [{ status: toStatus(item.status), message: str(item.message) || null, createdAt: str(item.created_at) }];
    }),
  };
}

export interface TimelineStep {
  key: string;
  labelKey: MessageKey;
  /** Null = has not happened yet. */
  at: string | null;
  reply: string | null;
}

/** "Received" comes from `created_at`, then what happened, then the steps still ahead. */
export function timeline(ticket: TicketDetail): TimelineStep[] {
  const steps: TimelineStep[] = [{ key: 'received', labelKey: 'support.step.received', at: ticket.createdAt, reply: null }];
  ticket.updates.forEach((u, i) => {
    // An update that stays or goes back to OPEN is either a reply or a reopening.
    const labelKey: MessageKey =
      u.status !== 'OPEN' ? STATUS_KEYS[u.status] : u.message ? 'support.step.reply' : 'support.step.reopened';
    steps.push({ key: `update-${i}`, labelKey, at: u.createdAt, reply: u.message });
  });
  const ahead: TicketStatus[] =
    ticket.status === 'OPEN' ? ['IN_REVIEW', 'RESOLVED'] : ticket.status === 'IN_REVIEW' ? ['RESOLVED'] : [];
  for (const status of ahead) steps.push({ key: `next-${status}`, labelKey: STATUS_KEYS[status], at: null, reply: null });
  return steps;
}

export interface Draft {
  category: SupportCategory | null;
  message: string;
  screenshot: string | null;
}

export const EMPTY_DRAFT: Draft = { category: null, message: '', screenshot: null };

export function draftErrors(draft: Draft): { category?: MessageKey; message?: MessageKey } {
  const length = draft.message.trim().length;
  return {
    ...(draft.category === null ? { category: 'support.send.categoryRequired' as const } : null),
    ...(length < MESSAGE_MIN || length > MESSAGE_MAX ? { message: 'support.send.messageShort' as const } : null),
  };
}

/** `POST /feedback` answer: the new ticket's id and code. */
export function parseSubmitted(data: unknown): { id: string; code: string } | null {
  const row = record(data);
  return row && str(row.id) && str(row.ticket_code) ? { id: str(row.id), code: str(row.ticket_code) } : null;
}

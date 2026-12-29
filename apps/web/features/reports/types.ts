/**
 * Reports v2 wire contract (RFE-153). Mirrors the backend source of truth, never guessed:
 *   `rakhal-backend/src/modules/reports/domain/contracts/*.ts` (enums, period, scope, metric-value,
 *   data-quality, snapshot, template) and `application/api/reports-api.{types,constants}.ts`.
 * Dates arrive as ISO strings (JSON), never `Date`.
 */

/* ----------------------------------------------------------------- enums */

export const REPORT_TYPES = ["WEEKLY", "MONTHLY", "ON_DEMAND"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_ORIGINS = ["SCHEDULED", "ON_DEMAND"] as const;
export type ReportOrigin = (typeof REPORT_ORIGINS)[number];

export const REPORT_STATUSES = ["QUEUED", "PROCESSING", "COMPLETED", "FAILED"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_DOMAINS = ["milk", "health", "reproduction", "finance", "feed", "cow_profile"] as const;
export type ReportDomain = (typeof REPORT_DOMAINS)[number];

export const REPORT_SCOPE_KINDS = ["SINGLE_COW", "GROUP", "ALL_ELIGIBLE"] as const;
export type ReportScopeKind = (typeof REPORT_SCOPE_KINDS)[number];

export const REPORT_ERROR_CATEGORIES = [
  "STORAGE_UNAVAILABLE",
  "DB_TIMEOUT",
  "QUEUE_UNAVAILABLE",
  "INVALID_CONFIG",
  "PLAN_LIMIT",
  "PERMISSION_DENIED",
  "RENDER_FAILED",
  "GENERATION_FAILED",
] as const;
export type ReportErrorCategory = (typeof REPORT_ERROR_CATEGORIES)[number];

/** Backend `ReportApiReason` values (`details.reason` on a 4xx). Keep in sync with reports-api.constants.ts. */
export const REPORT_API_REASONS = [
  "REPORT_NO_METRICS",
  "REPORT_TOO_MANY_METRICS",
  "REPORT_METRIC_NOT_ALLOWED",
  "REPORT_FINANCE_FORBIDDEN",
  "REPORT_INVALID_TEMPLATE",
  "REPORT_INVALID_SCOPE",
  "REPORT_INVALID_PERIOD",
  "REPORT_INVALID_IDEMPOTENCY_KEY",
  "REPORT_IDEMPOTENCY_CONFLICT",
  "REPORT_TOO_MANY_IN_FLIGHT",
  "REPORT_PDF_NOT_AVAILABLE",
  "REPORT_NOT_RETRYABLE",
  "REPORT_RETRY_LIMIT",
  "REPORT_OWNER_ONLY",
  "REPORT_TEMPLATE_UNAVAILABLE",
  "REPORT_PROCESSING",
  "REPORT_PREVIEW_BUSY",
  "REPORT_QUEUE_UNAVAILABLE",
  "REPORT_STORAGE_UNAVAILABLE",
] as const;
export type ReportApiReasonCode = (typeof REPORT_API_REASONS)[number];

/** Backend `PeriodErrorCode` forwarded as `details.code` alongside REPORT_INVALID_PERIOD. */
export const PERIOD_ERROR_CODES = [
  "INVALID_TIMEZONE",
  "INVALID_DATE",
  "INVALID_RANGE",
  "RANGE_TOO_LONG",
  "PERIOD_KIND_MISMATCH",
  "INVALID_PRESET",
] as const;
export type PeriodErrorCode = (typeof PERIOD_ERROR_CODES)[number];

/* ----------------------------------------------------------- period/scope */

/** Resolved period (snapshot / summary). `startDate`/`endDate` are farm-local YYYY-MM-DD, both inclusive. */
export interface ReportPeriod {
  start: string;
  end: string;
  startDate: string;
  endDate: string;
  timezone: string;
  label: string;
}

/** Period as stored on a report row (`ReportSummary.period`). */
export interface ReportSummaryPeriod {
  startDate: string;
  endDate: string;
  timezone: string;
}

export type ReportScope =
  | { kind: "SINGLE_COW"; cattleId: string }
  | { kind: "GROUP"; groupId: string; membershipAsOf: string }
  | { kind: "ALL_ELIGIBLE" };

/* ----------------------------------------------------------------- metrics */

export type MetricValueState = "value" | "missing" | "not_calculated" | "not_applicable";

/** Four explicit states. A missing figure is NEVER representable as 0. */
export type MetricValue =
  | { state: "value"; value: number; unit: string }
  | { state: "missing"; reason: string }
  | { state: "not_calculated"; reason: string }
  | { state: "not_applicable" };

export type ValueMetric = Extract<MetricValue, { state: "value" }>;

export interface Comparison {
  current: MetricValue;
  previous: MetricValue;
  absoluteChange: number | null;
  /** null when previous is 0 / not a value, or current is not a value. */
  percentChange: number | null;
  previousState: MetricValueState;
}

export interface SeriesPoint {
  /** Stable key, e.g. a farm-local YYYY-MM-DD. */
  key: string;
  value: MetricValue;
}

export interface BreakdownRow {
  key: string;
  label: string | null;
  value: MetricValue;
  source: string | null;
}

/** `<domain>.<name>` (e.g. `milk.total_yield`). */
export type MetricId = `${ReportDomain}.${string}`;

export interface MetricResult {
  metricId: MetricId;
  value: MetricValue;
  /** e.g. `offeredMinusRefusal` | `recordedActual` | `ledgerFeed5000`. See `sourceLabelKey`. */
  source: string | null;
  comparison: Comparison | null;
  series?: SeriesPoint[];
  rows?: BreakdownRow[];
  requiresPermission: string | null;
}

/* ----------------------------------------------------------------- snapshot */

export interface DataQualityFlags {
  incompleteCoverage: boolean;
  hasUnsubmittedDrafts: boolean;
  hasEstimatedValues: boolean;
  hasUnknownCosts: boolean;
  groupMembershipCurrentOnly: boolean;
}

export interface DataQuality {
  coverage: { expected: number; recorded: number };
  /** i18n keys like `reports.dq.incomplete_coverage` (free text possible: see `backendKeyOrText`). */
  notes: string[];
  flags: DataQualityFlags;
}

export interface SnapshotSection {
  id: string;
  domain: ReportDomain;
  /** i18n key, e.g. `reports.section.milk`. */
  titleKey: string;
  metrics: MetricResult[];
}

export interface ReportException {
  /** e.g. `milk.sudden_drop`. */
  code: string;
  domain: ReportDomain;
  /** i18n key, e.g. `reports.exception.milk.sudden_drop`. */
  messageKey: string;
  cattleIds?: string[];
}

export interface ReportSnapshotPayload {
  schemaVersion: number;
  reportType?: ReportType;
  calcVersion: number;
  templateVersion: number;
  farm: { id: string; name: string; timezone: string; logoKey?: string | null };
  period: ReportPeriod;
  previousPeriod?: ReportPeriod;
  scope: ReportScope;
  generatedAt: string;
  includesFinance: boolean;
  sections: SnapshotSection[];
  exceptions: ReportException[];
  dataQuality: DataQuality;
}

/* ------------------------------------------------------------ report DTOs */

export interface ReportSummary {
  id: string;
  type: ReportType;
  origin: ReportOrigin;
  status: ReportStatus;
  templateVersion: number | null;
  period: ReportSummaryPeriod;
  scope: ReportScope;
  selectedMetricIds: string[];
  includesFinance: boolean;
  hasPdf: boolean;
  pdfBytes: number | null;
  attempts: number;
  errorCategory: ReportErrorCategory | null;
  /** Backend-localized text, capped at 200 chars. Prefer `errorCategory` + i18n. */
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
}

export interface ReportDetail extends ReportSummary {
  /** Present only when COMPLETED. */
  payload: ReportSnapshotPayload | null;
}

/* ------------------------------------------------------------- monthly */

/** One finished farm-local month (`GET /reports/months`), newest first. */
export interface ReportMonth {
  month: string;
  report: ReportSummary | null;
}

/** `POST /reports/monthly`: get or create. */
export interface MonthlyReportResponse {
  created: boolean;
  report: ReportSummary;
}

export interface ReportDownload {
  blob: Blob;
  /** Parsed from Content-Disposition; falls back to `report-<id>.pdf`. */
  filename: string;
}

/* ------------------------------------------------------------- type guards */

export const isValueMetric = (v: MetricValue): v is ValueMetric => v.state === "value";
export const isMissingMetric = (v: MetricValue): v is Extract<MetricValue, { state: "missing" }> =>
  v.state === "missing";
export const isNotCalculatedMetric = (v: MetricValue): v is Extract<MetricValue, { state: "not_calculated" }> =>
  v.state === "not_calculated";
export const isNotApplicableMetric = (v: MetricValue): v is Extract<MetricValue, { state: "not_applicable" }> =>
  v.state === "not_applicable";

export const isTerminalStatus = (status: ReportStatus): boolean => status === "COMPLETED" || status === "FAILED";
export const isPendingStatus = (status: ReportStatus): boolean => status === "QUEUED" || status === "PROCESSING";

export const isReportApiReason = (v: unknown): v is ReportApiReasonCode =>
  typeof v === "string" && (REPORT_API_REASONS as readonly string[]).includes(v);

# Archived documents

Historical documents kept for context only. **Do not claim tickets or follow instructions in these
files** — they describe the old, pre-monorepo workflow and are superseded by the claim protocol in the
root [`AGENTS.md`](../../AGENTS.md) and [`docs/work/README.md`](../work/README.md).

| File | What it was | Superseded by |
|---|---|---|
| `IN_FLIGHT.md` | Concurrency lock / claim board of the old `rakhal-consumer-frontend` repo (last updated 2026-11-15) | `docs/work/claims/<id>.md` via `node scripts/work.mjs` |
| `PROJECT_PROGRESS.md` | Ticket registry (RFE-NNN) of the old frontend repo | claim files + the plan rows |
| `CURRENT_STATE.md` | Running changelog of the old frontend repo (last entry 2026-11-04) | `docs/mobile/HANDOVER.md`, PR descriptions, `docs/work/LESSONS.md` |
| `auth_implementation_stage.md` | Resumable tracker for the auth/authorization implementation — **all stages completed** | ADRs + `apps/api/docs/TEMPLATE_OVERVIEW.md` |
| `plan.md` | The auth/authorization design plan that fed the stage tracker | ADRs + `apps/api/docs/TEMPLATE_OVERVIEW.md` |
| `migration/` | Dated migration status snapshots, wave diffs and commit maps (M0–M6). **`baseline/web-routes-92e24e8.txt` stays at `docs/migration/baseline/`** — CI's web route-parity gate (`web.yml`) reads it literally; the other M0 baselines are archived. | `docs/migration/README.md` + the numbered guides (still in place) + `docs/decisions/ADR-004-migration-strategy.md` |

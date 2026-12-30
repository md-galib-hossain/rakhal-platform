# Lessons by topic

Read this first, then open only the entries you need in [`LESSONS.md`](LESSONS.md) (search for the ID or date). One line per trap; the entry has the cause and the full fix. `LESSONS.md` stays append-only: when you add an entry there, add its line here in the same PR.

## Screens and sheets (mobile)
- Fog under a sticky header washes out the first row: T-20261229-galib-01
- List page order: KPIs, then one sticky block (title and add, search and filter, chips), fog under it, then the list: T-20261216-galib-08, T2 (2026-12-18, second)
- Sheet with Save or Done: fixed header, scrolling body, pinned footer with Cancel: T-20261216-galib-08, T2 (2026-12-18, first)
- Reuse the shared control before building one: T-20261216-galib-08
- Redesign means compact and native, not the web page in a column: T2 (2026-12-18, first)
- Direct actions instead of confirmation chains; edit rows look like list rows: T-20261216-galib-10
- A value that changes must move, not jump: T-20261218-claude-07; KPI figures count up: T2 (second)
- Same page loaded twice on a fast scroll: T-20261231-galib-06
- Infinite scroll, no "Load more": T2 (second). Required and optional fields are marked: T2 (second)
- More items are hidden tabs, not stack routes: T-20261216-galib-11, T-20261216-galib-12, T-20261218-claude-13
- Picker sheet beside the form sheet, not inside it: T-20261223-galib-01; keep the form visible under a picker: T4-S4
- Unmeasured is a dash, never 0: T-20261221-galib-01. Litres need fraction digits: T-20261224-galib-07
- Unsaved input is keyed by everything the field is keyed by: T-20261226-galib-03
- One create sheet, several entry points: T-20261219-galib-03
- One network message and one retry per screen: T-20261228-galib-01
- Drag inside a Modal does nothing (claim the touch at start): UI25
- Queued writes of another farm show on this farm's screen: T-20261230-galib-05

## Bangla text and large font (mobile)
- Badge text missing from a card's screen-reader label: T4-S3 (2026-12-30)
- Last word missing in a badge, chip or tag: T-20261217-galib-03, T-20261224-galib-16, T4-FIX
- Last word missing in a header, label or button: T-20261218-claude-06, T-20261222-galib-06, T-20261224-galib-13, T-20261226-galib-01 (settings)
- Label growth broke a content-sized button: T-20261222-galib-09
- SVG backdrop does not grow, podium order by content height, taps landing outside Expo Go: T-20261228-galib-03
- Stack at large font instead of squeezing: T-20261217-galib-02, T-20261218-claude-11, T-20261222-galib-14, T-20261226-galib-04
- Title and button in one row: T-20261222-galib-10, T-20261222-galib-11. One-line figures: T-20261218-claude-09
- Text moved off a picture needs the theme colour: T-20261222-galib-15. Hard-coded units: T-20261216-galib-11

## Layout and keyboard (mobile)
- Which button may be filled (rare actions are not), and animating open/close so it shows on a phone: T-20261230-galib-11
- Keyboard closing while a search refetches (skeleton replaced the toolbar): T-20261230-galib-14
- Dropped pull request after a save, toast behind the keyboard, stale API build: T-20261229-galib-03
- Focused input and the keyboard: T-20261224-galib-09, T-20261224-galib-15, T-20261226-galib-01, T-20261226-galib-07, T-20261228-galib-09. Cursor but no keyboard on an input animating open: T-20261230-galib-10
- `flex: 1` in shared controls, double list padding, unequal buttons: T-20261216-galib-09, T-20261222-galib-02
- Focus ring clipped by a scroller: T-20261222-galib-07. Row wrapper must shrink: T-20261226-galib-05
- Badge or chip drops its last Bangla word: T-20261226-galib-01, T-20261227-galib-09
- Pressed overlay needs a radius: T-20261216-galib-08. Wrapped row leaves a gap in a list header: 2026-12-24 (mobile activity log)
- Hook after an early return crashes on device: T-20261217-galib-02

## Emulator and Expo Go
- Start Metro, API address, offline testing: 2026-11-16. `CI=1` stops file watching: T-20261217-galib-02
- Stale bundle or another session's bundle: 2026-12-08 (device pass), T3, T-20261222-galib-10, T-20261226-galib-04
- Blind taps, open keyboard, Android Back: T-20261206 and inventory series (2026-12-07), T-20261216-galib-10, T-20261226-galib-07, T4-S4
- One emulator, several sessions: T-20261224-galib-06. Emulator gone or hanging: T-20261221-galib-01
- Dark theme, language, font switches: T-20261216-galib-11. adb paths in Git Bash: T3, T-20261219-galib-03
- Native modules missing in Expo Go: AUTH1, T8, T-20261221-galib-02
- When to run TalkBack: T-20261218-claude-12

## Accounts and shared dev data
- Demo passwords and the 15-minute lock: 2026-12-08 (device pass). Login throttle: T3, T-20261219-galib-03
- Check the farm before writing: T3 (feed grid), T-20261219-galib-03. Demo Farm is huge: T3
- A new farm lacks feeding access but has starter feed items: T3, T-20261219-galib-01
- Never edit activity log rows on a shared farm; throwaway farm cleanup: T-20261227-galib-02
- Unset id in a bulk delete removes every row: 2026-12-24 (e2e cleanup guard; full e2e run)

## Web
- Server and first client render differ when the shell already cached a query (React #418): T-20261228-galib-02

## Tests
- Jest finds nothing in a worktree: 2026-11-16 (mobile), T-20261222-galib-13 and T-20261224-galib-01 (API)
- React Native Testing Library `act`, unmount, await every press: inventory series, T-20261208-galib-05, T-20261222-galib-11
- e2e owner login lands on a Free-plan farm, 403 on formulator routes: T-20261227-galib-09
- Milk rows carry a time of day, group by day not by `logDate`: T-20261227-galib-10
- Test a health course through its final dose (finishing archives the case): T-20261231-galib-05
- e2e: a name pattern can match your worktree folder and run everything: T-20261227-galib-10. Run in batches or one spec at a time: T-20261208-galib-04, T-20261208-galib-09, T-20261219-galib-01, T-20261221-galib-01
- Animation and load flakes: T-20261208-galib-10, T-20261219-galib-03, T-20261218-claude-07
- `Promise resolution is still pending`: T-20261208-galib-10. Focus effect loops in Jest: T-20261224-galib-06
- Fixtures must copy a real response: T-20261224-galib-01 (Finance device check), T4-S2
- A label test must be able to fail: T-20261218-claude-12

## API and data shapes
- File upload from mobile: `expo/fetch` FormData takes `File`, not `{uri,name,type}`; the photo is not in `/profile`: T-20261228-galib-08
- Unknown query params return 400: T-20261206-galib-01, T-20261221-galib-01
- Feed grid read and confirm: T3 (feed grid), T-20261218-claude-13. Feed items, stock, paging: T-20261219-galib-01, -02, -03
- Prisma `Decimal` arrives as a string: T-20261222-galib-13, T4-S2
- Purchases: payment state and paying: T-20261221-galib-02, T-20261221-galib-04. Checkout replay: T-20261227-galib-01
- Sickness goes through cattle events: T4. Double-tap guard: inventory series
- Permission keys with several dots: T-20261226-galib-01 (settings). New verbs go in the API client: same
- Activity log chain needs a lock: 2026-12-24 (hash chain). Lists over 100 pages: T4-FIX
- AQR is computed, never add points; closed health cases have `deletedAt`; OpenAPI enum order moves: T-20261227-galib-10
- Push notifications: T8. Refresh token call: T-20261221-galib-01

## Database and migrations
- Prisma asks to reset, hand-written SQL: 2026-11-16, T-20261219-galib-01. New enum values, `prisma format`, group members: T-20261221-galib-05
- Which Postgres the dev API uses: T-20261208-galib-09

## Files, shell and git
- CRLF files and safe edits: T3 (feed grid), T-20261216-galib-08, T-20261219-galib-02
- i18n keys are camelCase: T-20261221-galib-02
- `next-id` can return a used claim ID: T-20261227-galib-10
- PowerShell and cmd quoting, `pnpm.cmd`, BOM in commits: T-20261208-galib-02, T-20261208-galib-04, T-20261221-galib-02
- New worktree: install, `next-env.d.ts`, junctions: T-20261208-galib-07, T-20261219-galib-02, T-20261222-galib-13, T-20261208-galib-04
- API lint rewrites files: T-20261208-galib-09. `expo install` reformats `app.json`: 2026-11-16

## Claims, CI and deploy
- API unit tests in a worktree run 1 suite only: T-20261228-galib-03
- Claim check needs `--base origin/develop`: T-20261206-galib-01, T-20261215-galib-01, T-20261222-galib-11
- Claim file must exist first; run from the worktree root: T-20261208-galib-02, T-20261222-galib-11, T-20261222-galib-13
- Docs-only PRs and the `no-claim` label: closing claim T2 (2026-12-18). Files CI reads: T-20261215-galib-01
- Two sessions on shared files: T-20261221-galib-02
- Deploy, backups, image tag, backfills: T-20261221-galib-06
- Expo Go shared session across worktrees; download timeout must cover the body: RPTM2

## API e2e data
- A spec writes into a real farm, or its throwaway farm is never deleted: E2E-FARMS
- E2e spec leaves farms or users behind; counts move under your run: E2E-TEARDOWN

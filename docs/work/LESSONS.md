# Lessons (append-only)

Hard-won traps. Add an entry at the bottom: **date, who, what happened, the fix.** Never edit or delete old entries; add a correction as a new one. Looking for a topic? Start with [`LESSONS-INDEX.md`](LESSONS-INDEX.md).

## 2026-11-16, repo owner sessions (seeded from `AGENTS.md`)

- **Jest finds nothing inside a git worktree under `.claude/`.** Default `testMatch` skips the path. Fix: `pnpm exec jest --ci --testMatch "**/src/**/*.test.tsx"` in `apps/mobile`.
- **`expo install` reformats `app.json`.** Undo the formatting churn before committing (it shows up as an unrelated diff).
- **Expo Go cannot load the bundle with Wi-Fi off.** Test offline by keeping the phone connected and stopping the API.
- **`10.0.2.2` hangs on the Pixel 8 emulator image.** The app derives the API address from Metro's host: start with `EXPO_PUBLIC_API_PORT=<port> pnpm exec expo start --port 8081 --clear` and open `exp://<LAN IP>:8081`.
- **Prisma asks to reset the database because old migrations were edited.** Do not reset the shared dev DB. Write the migration SQL by hand, apply it with `prisma db execute`, then `prisma migrate resolve --applied <name>`.
- **`node:sqlite` returns null-prototype row objects.** `deepEqual` against plain objects and `instanceof Object` checks fail in `test/` helpers; copy rows (`{ ...row }`) first.
- **Harness hooks are harness-specific.** Claude Code GateGuard-style hooks deny the first Write/Edit of a file until you state facts; Antigravity has none. Neither is part of the repo, so never write a task that depends on one.
- **The e2e suite and device tests share one dev database.** Use far-future dates, create your own rows, delete them afterwards.

## 2026-11-19, Nexus / Antigravity session (AUTH1)

- **Static import of `expo-sqlite` crashes Expo Go on Metro startup if native binary is unavailable.** Static top-level `import * as SQLite from 'expo-sqlite'` executes `requireNativeModule('ExpoSQLite')` at bundle evaluation time, crashing Expo Router with `Cannot find native module 'ExpoSQLite'`. Fix: Use dynamic `import('expo-sqlite')` guarded by `isExpoSqliteAvailable()` to keep runtime fallback intact.
- **Conflating security policy copy with credential errors creates false user alarm.** Appending "After several wrong tries the account is locked for 15 minutes" to the 401 error message caused users to believe they were locked out on their very first attempt. Fix: Keep standard 401 copy purely informative ("Incorrect email, username or password. Please try again.") and reserve lockout notices strictly for actual 429 / lockout conditions.

## 2026-12-06, Nexus / OpenCode session (T-20261206-galib-01)

- **\work.mjs check\ defaults to \origin/main\ as base, which lags \develop\.** On a fix branch off \origin/develop\ the default run reports dozens of false 'outside claim paths' errors for files already merged via PRs (e.g. apps/web/api files from PRs #88-#91). Fix: always pass \--base origin/develop\ when the branch is based on develop; 0 errors then means 0 errors.
- **\orbidNonWhitelisted\ turns guessy query params into 400s.** \GET /inventory/units\ accepts only \dimension\/\includeArchived\ (\ListUnitQueryDto\); the habit of adding \limit=100\ to list calls 400s here even though other list routes accept it. Fix: check the route's query DTO in openapi/customer-api.json before adding params.

## 2026-12-07, Nexus / OpenCode session (inventory write series, galib-04..07)

- **Never call `view.unmount()` inside an RTL test in this setup.** It breaks the NEXT `mount()`: providers never flush and `screen.toJSON()` stays null. Let RTL auto-cleanup own teardown.
- **A toast alive at the end of a test delays the next mount's fixed provider wait.** Keep toast/offline-heavy tests last in the file (with a comment), as the inventory suites do.
- **Waiting on a generic empty state after switching an inventory category races the switch.** `inventory-empty` is already true on the previous tab, so the next lookup fails. Wait on a category-specific testID (e.g. `inventory-milk-add-tank`).
- **Android Back (keyevent 4) with the IME open closes the whole SheetModal and loses the form.** Use Enter (keyevent 66) to blur a field. The IME can also reopen between taps and swallow them (`dumpsys input_method | findstr mInputShown`); tap the sheet header to dismiss it before pressing footer buttons.
- **A drag that starts on the sticky search/filter header does not scroll the list** (the header owns the gesture). Start below it; on sheet bodies use x near the edge (e.g. 1020) so the drag does not start on a text input.
- **A state-only busy guard allows a double-tap double-POST.** Use a synchronous `useRef` guard for one-shot actions such as set-primary.

## 2026-12-08, Nexus / OpenCode session (device verification pass)

- **Expo Go can silently serve a bundle from a different Metro port.** When Metro :8082 died, Expo Go kept running and later loaded the :8081 bundle from the main checkout - the milk Add-tank button simply vanished (the code was fine). Before trusting a device run, check the port is listening and was started from the worktree under test; restart with `expo start --port <p> --clear` and reload from that port.
- **Repeated wrong demo passwords lock the account for 15 minutes.** Seed passwords are in `apps/api/prisma/seed.ts:92-97` (owner `DemoPass123`, manager `ManagerPass123`, worker and worker2 `WorkerPass123`). `User.lockedUntil` in the dev DB shows the lock; use `worker2@demo.rakhal.test` or wait instead of retrying.
- **With the IME open, footer buttons move up.** On the login screen `login-submit` moved from [53,1390][1028,1537] to [53,1570][1028,1717] when the keyboard opened; a tap at the old coordinates silently hits the error area. Dump the current bounds before tapping, or blur the field with Enter (66) first.

## 2026-12-08, OpenCode / codex session (T-20261208-galib-02)

- **`pnpm.ps1` is blocked by the machine's PowerShell execution policy.** Calling `pnpm` from a PowerShell session resolves to the `pnpm.ps1` shim and fails with a script-not-allowed error. Fix: invoke `pnpm.cmd` explicitly in every shell command.
- **`work.mjs claim` rejects placeholder frontmatter slugs.** Seeding a claim file with placeholder `agent`/`harness`/`branch` values and claiming afterwards fails validation. Fix: write the real frontmatter values (agent: codex, harness: opencode, branch name) into the claim file before running `work.mjs claim`.
- **PowerShell here-strings / `Set-Content -Encoding utf8` prepend a BOM, which corrupts commit subjects.** `git log` shows an invisible BOM inside the subject line. Fix: write the commit message with the editor's write tool (no BOM) and commit via `git commit -F <tempfile>`.

## 2026-12-08, OpenCode / codex session (T-20261208-galib-04, API slice)

- **`scripts/e2e-batches.mjs` cannot run on this machine — route around it, don't fix it.** It spawns `node node_modules/jest/bin/jest.js`, which cannot resolve `express` from the pnpm store, while `pnpm exec jest` resolves fine. Fix: replicate the runner's mode manually — batches of ~25 sorted specs, one fresh `pnpm exec jest --config ./test/jest-e2e.json --runInBand --forceExit --testPathPatterns "<escaped alternation>"` process per batch (this is what CI's `test:e2e:batched` does; a single parallel jest run over the whole suite fails differently — cross-suite "Cannot use a pool after calling end on the pool" contamination).
- **A regex alternation containing `|` passed to `pnpm.cmd` from PowerShell is mangled by cmd.exe** (quote loss → `'b' is not recognized as an internal or external command`). Fix: wrap the whole invocation in `cmd /c "pnpm exec jest … --testPathPatterns ""(a|b)\.e2e-spec"" …"` with doubled inner quotes.
- **`Get-ChildItem *.e2e-spec.ts | % BaseName` keeps the `.e2e-spec` suffix** (it strips only `.ts`); appending the runner-style `\.e2e-spec` again yields `admin\.e2e-spec\.e2e-spec` and jest reports "No tests found". Use the escaped basename as-is — it is already unique per file.
- **`pnpm exec` in a throwaway `git worktree` with junctioned node_modules triggers a deps-state mismatch** and pnpm tries to purge the modules dir — which follows the junction back to the real checkout's `node_modules`. Fix: `pnpm --config.verify-deps-before-run=false exec …` in the clean worktree (never set `CI=true` to get past the no-TTY abort — that would let the purge through).

## 2026-12-08, OpenCode / codex session (T-20261208-galib-05, semen visual completion)

- **fireEvent.press + immediate unmount wedges React's act scope in RNTL 14.1/React 19.3 — flush with an empty `await act(async () => {})` before unmounting.** RNTL 14.1 wraps every `fireEvent` in an async act whose scope pop lands on a microtask, so an unawaited press still holds the scope open; the next act's pop then interleaves, logs "overlapping act() calls" and leaves the scope permanently elevated — later `mount()`s never commit (`screen.toJSON()` stays null) and SheetModal's 100ms focus timer can outlive teardown in wedged states (crashing the worker after the Jest env dies). Fix: `await fireEvent.press(...)` (so its own act closes), then `await act(async () => {})` (`import { act } from 'react'`) before the next mount/unmount/cleanup.

## 2026-12-08, OpenCode / codex session (T-20261208-galib-07)

- **`apps/web/next-env.d.ts` is gitignored/generated and missing in a fresh worktree, so `pnpm typecheck` fails with TS2307 on `@/public/*.svg`/`*.png` imports whose files clearly exist.** Fix: copy `next-env.d.ts` from the main checkout into the worktree (Next regenerates it on the next `next build`/`next dev` anyway); no code change is involved.

## 2026-12-09, OpenCode / codex session (T-20261208-galib-10)

- **Animation-dependent component tests flake under CI load when the swap waits on real-timer `AnimatePresence mode="wait"` transitions.** `DrilldownFilterPopover`'s sub-panel mounts only after the root panel's 0.16s exit animation with real timers; under CI load RTL's default 1s `waitFor` window expired (CI: 4.1s, "Unable to find Mastitis"). Fix: test-local `vi.mock("motion/react")` — AnimatePresence renders children directly, `motion.*` becomes a plain DOM stub that strips motion-only props (`variants/initial/animate/exit/transition/custom/while*/layout/drag/onAnimation*`), `useReducedMotion → false` — then assert synchronously, no `waitFor`. No skips, no timeout bumps.
- **`'Promise resolution is still pending but the event loop has already resolved'` from `node --test` is the SIGINT/SIGTERM termination path, not a test failure.** In Node 24.21.0 (`lib/internal/test_runner/harness.js`) the `terminationHandler` prints `Interrupted while running:` for the still-running per-file wrappers and cancels them via `exitHandler(true)` → `Test.postRun(ERR_TEST_FAILURE(..., kCancelledByParent))`, so the message lands on whichever files were still booting at signal time — never the culprit. Evidence (run 48093427419 attempt 1): `fail 0, cancelled 2` on `text-style` + `toast-timing`, fired ~0.4s after the concurrent `@rakhal/ui#test` failed, because `pnpm turbo run ... test` cancels the other running tasks when one exits 1. Before chasing a "flaky" node:test file, check for `Interrupted while running:` and a concurrent failing turbo task; a fully-synchronous file like `toast-timing.test.ts` cannot cause it.

## 2026-12-09, OpenCode / codex session (T-20261208-galib-09)

- **`scripts/e2e-batches.mjs` fixed — the "cannot resolve express" was a missing NODE_PATH, not pnpm magic.** pnpm's `.bin/jest.cmd` shim sets `NODE_PATH` to the pnpm store including the workspace's hidden hoisted dir `node_modules/.pnpm/node_modules` — under pnpm's symlinked layout that is the only place transitive deps such as `express` resolve from, and a bare `node node_modules/jest/bin/jest.js` has no NODE_PATH. This supersedes the 2026-12-08 "route around it, don't fix it" entry: the runner now sets NODE_PATH itself and spawns node directly (no shell, so the batch regex survives cmd.exe verbatim).
- **Verify environment claims against the machine before documenting them.** The dual-Postgres ticket claimed the API's `DATABASE_URL` points at `localhost:1234` (a standalone Windows Postgres). Reading `.env` (db+port only), `netstat` and `docker ps` disproved it within the hour: dev API, `pnpm seed` and e2e all talk to the Docker `rakhal-postgres` on 5432 (`POSTGRES_DB=rakhal-dev-local`). The doc now says exactly that (docs/mobile/device-testing.md §1a) plus how to check before seeding.
- **`pnpm lint` (apps/api) runs eslint with `--fix` and rewrites unrelated files** — treat it as a mutation, not a read. Running it "to see the state" modified 6 files outside the task and complicated a stash recovery. Fix: lint only the touched files (`pnpm exec eslint <paths>`), never the whole package just to check.
- **Full e2e on the shared dev DB can fail en masse for environmental reasons** (~70 tests across 7 of 9 batches: reproduction-*, admin, settings, scoreboard; identical failure reproduced through the untouched `pnpm exec jest` path). Before blaming a runner or PR change, reproduce the failing suite through the pre-change command; if that fails the same way, it is pre-existing DB/state, not the change.

## 2026-12-15, opencode (T-20261215-galib-01, docs hygiene)

- **work.mjs check without --base diffs against origin/main.** On a develop-based branch it reports hundreds of false "outside the paths" errors for every file develop has changed since main. Fix: always run 
ode scripts/work.mjs check --base origin/develop for develop-branch work (matches the CI job).
- **CI reads some docs/migration/baseline/ files literally.** web.yml's route-parity gate hardcodes docs/migration/baseline/web-routes-92e24e8.txt; archiving it fails the web job with "missing baseline". Fix: that file stays put (the rest of the baselines are safe to archive); grep .github/workflows/ for a path before moving anything under docs/migration/.
- **When a PR only *adds* moved copies, old-path deletions stay unstaged.** git add <newdir> does not stage the deletion at the old path, so the PR tree briefly contains both copies and check passes because nothing registers as changed. Fix: git status --short after every commit and stage the old paths explicitly.

## 2026-12-16, claude-code session (T3 feed grid)

- **`GET /feed/grid?date=` returns every active cow of the farm, not a page.** On the shared dev DB (8576 leftover `E2E` cows, 17 sections) the payload is huge and has no cursor, so the screen must filter by section client-side and render with a virtualized list. Real farms are far smaller, but do not assume a page limit. Read the real payload first: the grid is program sections (`sections[].lines`, `cattle_ids`) plus `cows[].planned_kg_by_line`, not a flat cow table.
- **`POST /feed/grid/confirm` with `entries` is scoped to exactly those cows; without `entries` it confirms the whole farm's drafts and carried-forward defaults.** Always send `entries` from the screen. Each entry's `lines[]` needs `planLineId`, `sourceType` and `feedItemId` or `feedStockId`; the cow-level `refusalKg` is split across lines by the server. A cow may be confirmed several times a day, so the screen skips cows with `confirmed_offered_kg > 0` to avoid double feeding.
- **`apps/mobile/src/i18n/messages.ts` has CRLF line endings.** A string replace on `"\n\n"` silently matches nothing: detect `\r\n` first (the node parity test would not catch missing keys until a screen uses them).
- **Never press a state-changing button on the owner's own farm during a device run.** The emulator's stored session was `GALIB_DAIRY_1`, not Demo Farm; confirm draws real stock. Check the farm name before a write.

## 2026-12-16, Claude Code session (T3 device verification)

- **A new farm has no feeding entitlement.** `POST /farms` then any `/feed/plans` call answers `403 Feature is not enabled`; use Demo Farm with your own prefixed rows (cows, feed item, plan) and delete them after. `POST /feed/plans` lines need `feedItemId`; a feed item needs a `nutrition` profile (`dmPct`, `cpPct`, `meMjPerKgDm`) and `feedClass` FORAGE/CONCENTRATE/...; cattle archive takes `reason` sold|deceased|culled|archived.
- **Retrying a throttled `/auth/login` extends the block** (Redis key `throttle:<hash>:blk`, ~9 min). Stop calling, cache the refresh token, and scope with `POST /auth/refresh`.
- **Git Bash mangles `/sdcard/...` in adb arguments.** Set `MSYS_NO_PATHCONV=1`, or `uiautomator dump` and `cat` fail.
- **Expo Go can show a stale bundle after a Metro restart.** After `--clear`, force-stop Expo Go (`adb shell am force-stop host.exp.exponent`) and reopen the `exp://` URL; check by scrolling, not by trusting the first screenshot.
- **Demo Farm preselects a huge program.** The Feeding screen opens on an E2E mixture with 8,560 pending animals; pick your own chip before Confirm.

## 2026-12-16, Claude Code session (T-20261216-galib-08, owner review of the feeding screen)

- **Reuse the control the app already has before building a new one.** The feeding screen got its own text-field search, its own date field and its own wrapping `Chip` row while the Animal and Milk screens already had a search bar, a date pill and category chips: the owner saw three screens that looked different. Before any list or filter UI, open the Animal list and the Milk screen, copy their order, spacing and controls; if a control is private to one screen, extract it to `components/forms/` (now `SearchField`, `DatePill`, `FilterChips`) instead of making another.
- **Screen order for a list page is fixed: KPIs, then search + date on one row, then filter chips, then the list.** Top padding is `spacing.xs` as on Milk, not `md`: a big gap under the app bar is the first thing the owner notices.
- **A sheet with an action button (Done, Save) and a long list: the footer is outside the scroll.** `SheetModal` scrolls everything by default, so Done went off-screen with the list. Use `scrollable={false}` plus `heightFraction`, a fixed header (title, search, chips), a `ScrollView flex:1` for the list and a fixed footer. Every modal that edits something also needs a Cancel next to Done (Cancel must undo: snapshot on open, restore on Cancel).
- **`PressableSurface` draws its pressed overlay from the style's `borderRadius`.** A row or checkbox with no radius shows a sharp grey rectangle when pressed or focused; give every pressable a radius (`radius.md`) and horizontal padding so a checkbox never touches the edge. Selected rows get a rounded `successTint` fill with a `primary` border, never a bare grey block.
- **Group a long item list the way the web does: chips All / Plans / one per feed class, and under All show a heading per class.**
- **Python edits on this repo's TS files: they can contain mixed `\r\n` and `\n` line endings.** A `str.replace` with `\n` silently matched nothing in half a file (tsc then reported missing names). Normalise the file to LF first, or check `file <path>`, and read/write `messages.ts` as UTF-8 (Bangla).

## 2026-12-16, Claude Code session (T-20261216-galib-09, emulator run of PR 142)

- **Jest cannot see layout: run every UI change on the emulator before opening the PR.** PR 142 passed tsc, eslint and 15 jest tests and still shipped a search box and chip row that stretched to fill the whole sheet. Cause: a shared control with `flex: 1` (and a horizontal `ScrollView`, whose default is `flexGrow: 1`) grows vertically inside a column. Shared controls must not set `flex: 1` themselves (the caller wraps them in a `flex: 1` View in a row) and a horizontal `ScrollView` in a column needs `style={{ flexGrow: 0 }}`.
- **A screen header inside a `FlatList` must not repeat the list's horizontal padding** (`contentContainerStyle` already pads it): the feeding header sat 16dp further in than the cards. Render the empty state in a padded wrapper instead.
- **Buttons side by side need the same `size`.** Default size differs between variants; pass `size="lg"` to both or the pair has two heights.
- **To test a worktree on the emulator without touching the main checkout:** `pnpm install --frozen-lockfile --offline` in the worktree, `EXPO_PUBLIC_API_PORT=5005 pnpm exec expo start --port 8082`, open `exp://<LAN IP>:8082` in Expo Go. adb lives at `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` (not on PATH).

## 2026-12-16, Claude Code session (T-20261216-galib-10, feed sheet redesign)

- **Do not model the owner's workflow as a state machine of confirmations.** The per-animal sheet had "Remove plan" -> choose keep/remove -> detach: three screens for what the owner called "remove all the plan's items, once, and feed something else". Prefer the direct action (a "Remove all" button, per-line remove) and let the existing picker do the rest; when a flow needs a dialog to explain itself, it is probably the wrong flow.
- **Edit rows follow the list-row pattern, not stacked form fields:** name + tag on the left, a boxed number input with the unit inside, an icon remove button on the right (`KgInput compact`). A full-width `TextField` with a label per line makes a long form of tall blocks.
- **Never drive the emulator with blind taps right after `am start`:** the bundle was still loading and the taps hit Android's home bar (Google Lens opened). Wait for a screenshot that shows the app before tapping coordinates.

## 2026-12-16, Claude Code session (T-20261216-galib-11, feeding header parity, Bangla and dark check)

- **Stack screens outside `(tabs)` reuse the shared `AppHeader`, not a private header.** `AppHeader` pads for the status bar itself, so wrap the screen in `SafeAreaView edges={['bottom']}` (not `top`). It has no back control: Android Back pops to the tab you came from. `tasks.tsx` still has the old arrow + title header if the owner wants it aligned too.
- **After a Fast Refresh or a live theme change on Android, Bangla text can render clipped** (second word missing: "নতুন পশু" instead of "নতুন পশু যোগ", "আজকের" instead of "আজকের খাদ্য"). It is a stale text measure, not a layout bug: `adb shell am force-stop host.exp.exponent`, reopen the `exp://` URL and look again before filing a fix.
- **A shared control with a hard-coded unit shows English in Bangla.** `KgInput` printed `kg` while everything around said কেজি: use `t('feed.kgUnit')` (key already existed in both languages).
- **There is no in-app theme switch.** Dark follows the system: `adb shell cmd uimode night yes|no`. The language switch is More > Settings (বাং / EN); restore both when you finish. The floating gear on screenshots is Expo Go's dev-menu button, not part of the app.
- **adb taps on a sheet that is still open hit the sheet, not the tab bar.** Take a screenshot before each navigation step after any Back press.
- **Correction (same session): a "same top as Milk/Animal/Home" request includes the bottom tab bar.** A stack route outside `app/(tabs)` has no bar, however you dress its header. Screens reached from More must be hidden tabs: add a `TABS` entry (not in `BAR_TAB_KEYS`) and a file in `app/(tabs)/`; the shell then supplies `AppHeader` and the bar, and `isMorePath` keeps More highlighted. `test/permissions-nav.test.ts` lists every tab for `*`. `app/tasks.tsx` is still a stack route without the bar.

## 2026-12-16, Claude Code session (T-20261216-galib-12, Tasks bottom bar)

- **Every More item must be a hidden tab, not a stack route.** Tasks had the same bug as Feeding (no bottom bar). Now `app/(tabs)/tasks.tsx` + a `TABS` entry. Adding a tab changes `visibleTabs`, so `test/permissions-nav.test.ts` expectations (owner `*`, worker with `task.read`) must list it; it is hidden from the bar through `BAR_TAB_KEYS`. Claim T2 (WP12) will fill the placeholder body.

## 2026-12-17, Claude Code session (T-20261217-galib-02, feeding layout at 200% font and Bangla)

- **`CI=1 expo start` turns Metro's file watching off.** Edits are silently not served and the emulator keeps showing the first bundle; screenshots look "unchanged". Start Metro without `CI` when iterating on a device, and check no old Metro still holds the port (`Get-NetTCPConnection -LocalPort`), or the new one exits with "Port is unavailable".
- **A hook placed after an early `return` crashes on device** ("Rendered more hooks than during the previous render") when the screen goes loading -> ready; the jest tests that start loaded do not catch it. Put `useWindowDimensions` and friends above the `load === 'loading'` returns.
- **At `fontScale >= 1.3` stack instead of squeezing.** Side-by-side label + count/kg box breaks Bangla words mid-word ("সব নি/র্বাচন/করুন"). Switch the row to a column (`useWindowDimensions().fontScale >= 1.3`) rather than relying on `flexWrap`, which did not move anything because the label still fit its basis.
- **Open, not fixed:** on a fresh bundle at normal font the "From plan" tag on item rows 2-4 of the sheet can still show the clipped text ("ফিড প্ল্যান" for "ফিড প্ল্যান থেকে") even after `force-stop`; row 1 is complete. The accessibility tree has the full text, so it is a text-measure paint issue, not truncation in our layout.

## 2026-12-17, Claude Code session (T-20261217-galib-03, clipped Bangla tag)

- **Fixed the open item above.** Cause: a `StatusBadge` label (Text with `flexShrink: 1`) in a row with a boxed input was painted from a stale wrapped native layout, so the badge box was full width but the last word sat on a hidden second line. Rows that repeat the same Bangla string showed it on every row but the first. Removing the wrapper View or `flexShrink` changed nothing; `numberOfLines={1}` fixed all rows. `StatusBadge` now has an opt-in `singleLine` prop; the feed sheet tag uses it at every font scale (the clip also hit row 2 at 200% when the tag was allowed to wrap; the earlier 200% check had only looked at row 1, so check every repeated row, not the first). If another short Bangla badge shows a missing last word, try `singleLine` first.

## 2026-12-18, Claude Code session (T-20261218-claude-06, clipped Bangla group header)

- **A semibold Bangla `Text` that is a bare flex child can lose its last word.** In the nutrition sheet the group header "শুষ্ক পদার্থ" showed only "শুষ্ক": Android measured the string narrower than it paints, so the width Yoga gave it was too small, the word wrapped to a second line and the card's `overflow: 'hidden'` cropped it. The same words in a row title were fine because that Text has `flexShrink: 1` and may wrap. Fix: `style={{ flex: 1 }}` on the header title (it takes the free width instead of its measured content width). Same family as the `singleLine` trap above: if a short Bangla label shows a missing last word, give it room (`flex: 1`) or `numberOfLines={1}`.
- **Check that a UI tweak actually reached the device before judging it.** Two earlier "fixes" for this header changed nothing on screen; only a full `force-stop` + relaunch of Expo Go showed the real result. When an edit "does nothing", suspect a stale bundle first.

## 2026-12-18, Claude Code session (T-20261218-claude-07, "Values move")

- **Rule, everywhere in Rakhal (owner, 2026-12-18): a value that changes on screen must move, not jump.** Progress and bars grow from the old width to the new one; totals, counts, money and quantities count from the old number to the new one; both unless the system has reduce-motion on (then set at once).
  - Duration 400-600ms (`MOTION_MS` = 500), ease-out (cubic). One curve, so a bar and the number beside it land together.
  - Use the shared primitives in `apps/mobile/src/components/motion/`: `AnimatedBar` (fill width), `AnimatedNumber` / `useAnimatedNumber` (counter), `CompletionMark` (a finished item), maths in `motion-math.ts` (node-tested). Do not hand-roll another timer or `Animated` call for a changing value.
  - First paint animates at most once, and only when the container itself just appeared (a sheet opening: `fromZero`). **Never animate inside a long virtualised list on scroll-in**: cards in `FlatList` start settled and only animate when their own value changes while on screen.
  - The final text must be exact: the counter ends on the real value (never a float residue), steps are rounded to the final figure's decimals, numbers go through `useFormat()` (Bangla digits) inside the `format` callback, numerals are tabular so the width does not jitter. The screen reader gets the final text, not the count.
  - Keep a changing row mounted: refetch silently and keep the old rows so the old value exists to animate from. Replacing the list with a spinner, or re-keying it, throws the old value away and the change looks like a jump again.
  - A "complete" state is not a green pill. It is a quiet ring-and-tick mark that scales in once plus text ("100%", "+0.4 kg over"); the bar pops once when it reaches 100%. Colour is never the only signal; no shadows.
- **Jest: a count-up from 0 is mid-way when you read it.** Wait for the end (`await waitFor(() => expect(getByText('0.3 kg left')))`) instead of asserting right after the sheet opens.

## 2026-12-18, Claude Code session (T-20261218-claude-09, card figures)

- **A one-line figure in a narrow column needs `adjustsFontSizeToFit`, not just `numberOfLines={1}`.** English "268.8/47.9" (energy, MJ) cut to "268.8/47…" in the five-column card strip while Bangla fitted. Fix: `adjustsFontSizeToFit` + `minimumFontScale={0.7}` on the figure (the column labels already did this). Check the longest figure (energy) in English, not only Bangla.

## 2026-12-18, Claude Code session (T-20261218-claude-11, KPI tiles at 200% font)

- **Side-by-side tiles with a label break words mid-letter at 200% font** ("Animals" became "Animal/s" in a third of the width). Do not shrink or wrap; switch the row to a column at `fontScale >= 1.3` and make each tile label-left, value-right (same rule as the stacked chart rows). Check every KPI row at 200% in English, the longest words first.

## 2026-12-18, Claude Code session (T2, Tasks hub, owner rejected the first UI)

- **Read `docs/work/LESSONS.md` BEFORE writing a sheet or a screen, not after.** The Tasks create sheet shipped with Cancel / Create task inside the scroll, the exact mistake lesson "A sheet with an action button... the footer is outside the scroll" (2026-12-16) already records and the owner had fixed once. Rule for every sheet or modal that has Save / Create / Done: `SheetModal scrollable={false}` + `heightFraction`, fixed header, `ScrollView flex:1` body, fixed footer with Cancel beside the primary action. Check it on the emulator with the longest form state before saying the sheet is done.
- **A mobile page is not the web page in a narrow column.** The first Tasks hub copied the web order (tabs, KPI pills, search, filters, a full-width New task button) and web-style tall cards; the owner dislikes the web UI and asked for a redesign. When a task says "redesign", look at the web only for data and behaviour. Copy the layout, density and controls of Home, Milk, Animal and Feeding. Do not spend a third of the screen on controls before the first row, and do not put a full-width primary button above a list (use the app's existing add affordance).
- **Compact rows, grouped the way the worker scans.** One row = what to do + when + who; extra detail lives in the detail sheet. Group by time (Overdue, Today, Upcoming) with counts, not one flat list.

## 2026-12-18, Claude Code session (T2, Tasks hub, second owner correction)

- **List page anatomy (Animals / Milk / Feeding), owner 2026-12-18:** KPI tiles are at the top and SCROLL away with the list. Directly under them ONE sticky block holds, in this order: the title row with the add action (compact button), search + filter, then the status chips. Do not separate the sticky and the scrolling part with a border: put the soft fog (SVG `LinearGradient`, card colour 1 to 0 opacity, 16dp, `bottom: -16`, `pointerEvents="none"`, as `CattleList` and `MilkScreen`) under the sticky block. Group headers (Overdue / Today ...) are plain rows, not sticky: a second sticky header would replace the controls.
- **No "Load more" button on a list: use infinite scroll.** `onEndReached` (threshold about 0.6) calls the page loader, a small spinner shows at the end while it loads, a failed page shows one retry line + button (never auto-retry in a loop: guard `onEndReached` with the failed flag). Keep `initialNumToRender`, `windowSize` and `removeClippedSubviews` set so a long list stays cheap. Reuse the existing pattern before inventing one: look at how the other list pages paginate first.
- **KPI / headline figures count up (owner 2026-12-18, applies to the whole project).** Any KPI tile or summary number that can change (Tasks, Animals, Milk, Feeding, Inventory, Home) uses `AnimatedNumber` from `components/motion/` with `fromZero` for its first appearance, so it counts from the old value to the new one (lesson "Values move"). A value that is not loaded yet shows "-" in a plain Text and mounts the `AnimatedNumber` when the data arrives. Pass the whole string builder as `format` (digits, `%`, units), so Bangla digits and the final text stay exact.
- **A form states which fields are required.** Required fields carry a red `*` and the sheet opens with a one-line legend ("* Required. The other fields are optional."); every optional field is labelled "(Optional)". No hidden "More options" fold in a create sheet: show the fields and let the body scroll, footer pinned.

## 2026-12-18, Claude Code session (T-20261218-claude-12, when to run TalkBack)

- **Do not run the full TalkBack matrix (theme x language x font scale) on every change.** Six passes in a row found one real gap (the sheet row missing its surplus, PR 164) and the other five found nothing, because labels are built from strings and figures and do not depend on theme or font scale. Pin the text in Jest (`FeedScreen screen-reader labels`), run TalkBack on a device only when a label, role, grouping or focus order changes, and once before `develop` goes to `main`. Rule: `AGENTS.md` (Mobile done) and `docs/mobile/device-testing.md` (When to run TalkBack).
- **A label test that cannot fail is worth nothing:** before trusting it, break the label on purpose (drop the surplus from the sheet row) and see it go red, then restore.

## 2026-12-18, Claude Code session (closing claim T2)

- **A docs PR that edits `docs/mobile/HANDOVER.md` or the plan is not "only `docs/work/**`", so it needs a claim-check exemption, and the `no-claim` PR label breaks CI.** The claims job also runs `scripts/work.test.mjs`; its CLI test expects `check` to fail for a file outside the claim's paths, but with the `no-claim` label the check is exempt, so the test fails ("Missing expected exception") and the PR cannot go green. Use a `hotfix/*` branch name for a docs-only close-out PR instead of the label (or fix the test to ignore PR labels).


## 2026-12-18, Claude Code session (T-20261218-claude-13, select all, calendar dots, bar order)

- **`GET /feed/grid/calendar?month=YYYY-MM` already exists (RAKHAL-434) and costs one call per month.** It says per day `complete | partial | missing | future | before_farm` by how many active animals have a feeding entry, not by nutrient need. Filled dot = `missing` or `partial` (an animal has nothing fed). The "fed but need not met" ring cannot be drawn from it: that needs the requirement per animal per day (a new, costly backend field), so the picker supports the ring (`status: 'partial'`) but the feeding screen does not send it yet. Do not fake it with N calls of `/feed/grid?date=`.
- **A hidden bar tab becomes a More item by editing three things together:** `TABS` order (it is the bar order), `BAR_TAB_KEYS`, `MORE_ITEMS` (+ `MoreItemKey` and the `href` union). The tests that name tab ids (`permissions-nav`, `nav-more-menu`, `TabsShell`, `TabsStacked` which uses the last bar label) all follow.

## 2026-12-18, Claude Code session (T8, push notifications)

- **Import `ExecutionEnvironment` from `expo-constants` and every test that mocks `expo-constants` with only `default` crashes.** `root-layout.test.tsx` mocks it as `{ default: { deviceName } }`, so the named export is `undefined` and `ExecutionEnvironment.StoreClient` throws at render. Compare `Constants.executionEnvironment === 'storeClient'` instead (that is the value of `StoreClient`).
- **A push tap on a cold start arrives before `/auth/me` has answered.** `permissions` is still `null`, and `can(null, ...)` is false, so a tap on an animal push was bounced to the inbox. When permissions are unknown let the target through (the screen's `PermissionGate` and the server are the real gate); only fall back to the inbox when permissions are known and lack the right.
- **Log-out cannot remove the push token after the fact:** `DELETE /notifications/devices` needs a valid access token, and `signOut` ends the session. Run it first through `useAuth().addBeforeSignOut` (best effort, capped at `SIGN_OUT_HOOK_MS`). A session the server expires cannot do it; the API re-points a token at the next user who registers it, so the gap closes at the next sign-in on that phone.
- **`expo-notifications` must stay behind a dynamic `import()` guarded by `pushSupport()`** (same reason as the expo-sqlite entry of 2026-11-19): in Expo Go on Android it logs an error on load and push does not exist. The only file that imports it is `src/notifications/push-native.ts`; tests mock that file.
- **`google-services.json` is a client file but still not committed:** `apps/mobile/google-services.json` is gitignored and `app.config.ts` takes the path from the EAS file variable `GOOGLE_SERVICES_JSON`. The service-account key (D8) is a different secret and never appears in the repo or a worktree.

## 2026-12-19, Claude Code session (T-20261219-galib-01, inventory single source of feed items)

- **Prisma: a hand-written migration cannot use `LATERAL` against the `UPDATE` target.** `UPDATE t SET x = s.v FROM t2 LEFT JOIN LATERAL (SELECT ... WHERE sub.id = t.id)` fails ("invalid reference to FROM-clause entry"). Use correlated scalar subqueries (`SET x = (SELECT ... WHERE ... = t.id LIMIT 1)`). Test a destructive migration on a scratch copy first (`CREATE DATABASE m28_scratch TEMPLATE rakhal-dev-local`, run, `DROP DATABASE`), then `prisma db execute --file` + `prisma migrate resolve --applied <name>` on the shared dev DB. The shared dev DB changes under every other checkout, so an old API build breaks against it afterwards: say so in the report.
- **A bulk `s/ingredientId/feedItemId/` over specs clobbers variable declarations and template strings (`${ingredientId}`, `let ingredientId: string`).** Rewrite only request-body keys and call sites, derive the new spec from `git show HEAD:...` so a bad pass is re-runnable, and run each spec alone.
- **e2e: run specs one at a time with the log noise filtered.** The test app logs JSON lines per request; pipe through `grep -v '"service":"rakhal-api"'`. `jest --testMatch` cannot be combined with the e2e config's `testRegex` (use `--testRegex 'name\.e2e-spec\.ts$'`); a pattern like `feed-.*` also matches the worktree path `inv-feed-single-source`, so it runs everything. The whole suite in one process runs out of memory: use `node scripts/e2e-batches.mjs`.
- **A feed's existence is independent of stock.** Zero stock must never delete, archive or hide a feed item: `FeedItem.nutritionProfileId` (required) and `defaultCostPerUnit` live on the item, lots (`FeedItemBatch`) only carry stock and cost. Specs that expected "a line the farm does not stock is `missing`" now see a `shortfall` with `available_kg: 0` (the line is defined, the shelf is empty).
- **Every new farm now carries the starter feed items, so a throwaway farm is no longer empty.** `deleteThrowawayOwner` deletes its feed items and profiles first, and list/count assertions on a fresh farm must account for them (or search by a run id).
- **`GET /inventory/feed-items/formulation` is capped at 500 rows.** A shared dev farm with hundreds of leftover `E2E ...` items will not show a new item there: assert on a throwaway farm.

## 2026-12-19, Claude Code session (T-20261219-galib-03, mobile phase 3 of inventory single source)

- **One create sheet, two entry points.** `FeedFormSheet` (mode `create`) is opened from Inventory and from the feeding picker; `onSuccess(message, created)` hands back `{id, name}` so the picker can select the new item. Do not build a second create form for the picker.
- **A form reorder can silently drop a row.** When the create sheet was reordered (name, class, unit, nutrition, price, optional "More details") the Unit row went with the optional block and the form could not be submitted. The jest test now asserts the class and unit rows exist in the create sheet.
- **The nutrition fields exist once** (`NutritionFields`), used by the create sheet and by `FeedNutritionSheet` (edit nutrition appends a profile). Null means "not measured", never 0: send only non-null values.
- **Zero stock is a badge, not a filter.** The picker row keeps the checkbox enabled and adds an "Out of stock" `StatusBadge`; the row label is pinned in `FeedScreen.test.tsx` ("feed item picker (ADR-026)").
- **`GET /inventory/feed-items/formulation` is capped at 500, sorted by name.** On a shared dev farm with hundreds of `E2E ...` leftovers a just-created item can be missing from that list. The picker selects by id, so it still works; check on a farm with fewer than 500 items.
- **Login throttle (10 per minute on `/auth/login`) lives in the shared Redis, so every API and every agent session shares it, and blocked attempts extend the block.** A helper script must cache the token, never log in per call; after a 429 stop for a few minutes.
- **adb on Windows cannot write `/tmp`.** Use `/sdcard/` for `uiautomator dump` and pull it, or keep helper scripts in the scratchpad. Use `MSYS_NO_PATHCONV=1` for adb paths in Git Bash.
- **Expo Go keeps the last session, and its current farm may not be the demo farm.** Check the farm name in the header before creating test rows, and delete them in the farm you created them in.
- **Jest at default parallelism flakes under load** (TextField, StepperField, ConfirmSheet timeouts); `--maxWorkers=3` is stable.
- **`line_type` on a feed plan line is now `FEED_ITEM | PREPARED`.** `INGREDIENT` no longer exists; fixtures and fallbacks must not use it.


## 2026-12-19, Claude Code session (T-20261219-galib-02, inventory single source, web)

- **A fresh worktree has no `node_modules`.** Run `pnpm install --frozen-lockfile --prefer-offline` at the worktree root before any `pnpm` script in `apps/web`. `tsc` may still print a few `Cannot find module '@/public/...svg|png'` errors until `next build` has generated `next-env.d.ts`; filter those when judging your own changes.
- **`apps/web/i18n/messages/{bn,en}.json` are CRLF in the working tree and hold prettier-style inline objects.** Never `json.load` then `json.dump` them: it rewrites thousands of lines. Edit by text blocks (insert or delete a key by brace matching), keep CRLF, and check bn/en key parity with a script afterwards.
- **Formulation must never read or cap by stock.** The old amount caps, "exceeds stock" toasts and the stock-exceeds submit check were removed. Stock is only an informational badge (icon plus text). Only TMR finalize and feeding log deduct stock, and the server answers 400 "Not enough ... in stock".
- **The plan editor used the first page of items only.** Use `useFormulationFeedItems` (`GET /inventory/feed-items/formulation`, no pagination, cap 500) for every picker so zero-stock items always appear.
- **Recipe line keys changed:** `item`, `item:lot`, `stock:<id>`. `distributionLineKey` is `feed_item_id ?? feed_stock_id`. A hand-rolled map keyed by `ingredientId` no longer matches anything.
- **The backend sends no per-field 422 `details` for feed-item create.** Do not build a field mapper for it; errors are form-level toasts.
- **A TMR needs at least one promoted-concentrate item (`sourceConcentrationId`) or a concentrate FeedStock line.** The server enforces it on create/update, so the web shows a hint in the create dialog instead of failing late.

## 2026-12-19, Claude Code session (T-20261219-galib-02, web live-test fixes)

- **A feed picker must be server-searched and paged; never assume the list fits one page.** `GET /inventory/feed-items/formulation` is cursor-paged now (`search`, `feedClass`, `limit` 1..500). Use `useFormulationFeedItems(params)` (infinite list) for pickers and `useFeedItemsByIds(ids)` to resolve the lines already in a recipe (nutrition, stock): a line can sit on a page the picker never loaded.
- **A page that is wider than the phone widens the layout viewport, so every `w-[calc(100%-20px)]` dialog gets wider than 390px.** Measure `document.documentElement.scrollWidth` with the dialog closed first: the Mixer "overflow" was a `whitespace-nowrap` page button, not the dialog.
- **A promoted concentrate item and its prepared batch are one mix.** The API reports `preparedStockKg` on the item and already folds it into `currentStock`/`stockStatus`; the Feeding picker lists the prepared batch (the row that is fed) and hides the promoted item when a batch exists, so the mix is never listed twice. Never print the raw `feedClass` enum word; use the class label keys.
- **Adjust-stock uses the item's own unit, not kg** (Crushed maize is in 50 kg bags): `adjustment: 10` added 500 kg. Convert before undoing test data.
- **`Edit`/Python text writes keep CRLF only if you read and write in text mode**; check `git diff --stat` stays small after touching the message files.

## 2026-12-21, Claude Code session (T-20261221-galib-01, mobile Feed Formulator)

- **The dev API on the usual port may run another checkout's code.** A new route returned 404 "not found" (it was matched as `/:id` by the old controller). Before an emulator check of a new route, build and start the API from your own worktree (`pnpm build`, then `PORT=<free> node dist/main`, `.env` copied in and deleted afterwards) and point Metro at it with `EXPO_PUBLIC_API_PORT`. Other sessions' Metro often holds 8081 and 8082: pick another port.
- **Run each e2e spec in its own jest process on Windows.** A `--testRegex a|b` is cut at the `|` by cmd.exe. In a worktree under `.claude/` API jest also needs `--testMatch "**/src/modules/feed/**/*.spec.ts"`.
- **`POST /auth/refresh` takes `refreshToken` and `farmId` in the JSON body.** Using the cookie jar fails with "invalid csrf token". The access token lives minutes: refresh before each scripted call, never log in per call (throttle).
- **`POST /feed/plans/preview-fit` wants `manual: { weightKg, milkTargetL }`** (not top-level `weightKg`), or `cattleId`; extra properties give 400.
- **Do not show 0 for a nutrient that is not measured.** The fit grid shows a dash and the "Not measured" badge; the web showed 0 (finding W6).
- **An emulator can vanish between sessions** (not killed by you). Cold boot: `emulator -avd Pixel_8 -no-snapshot-load`; if `adb shell` hangs for minutes, kill only the qemu you started, `adb kill-server`, boot again.
- **GateGuard denies the first Write of every new file.** State importers, API and the instruction in one line, then repeat the identical Write; the whole content is sent twice, so keep new files few and write each once.
## 2026-12-21, Claude Code session (T-20261221-galib-02, mobile Purchasing)

- **i18n keys must be camelCase segments.** `messages.test.ts` rejects `purchasing.method.CASH`; map enum values to keys through a lookup table (`purchasing.method.cash`, `...bankTransfer`), never build the key from the raw enum.
- **Purchase payment state is derived from amounts, not from `paymentStatus`.** A purchase part-paid at creation has `paidAmount > 0` and `outstanding > 0` but the server says `UNPAID`; show "Part paid" from the figures (`payDisplay`). The server `PARTIALLY_PAID` filter keeps its meaning (owner call).
- **Pay through `POST /purchasing/payables/:id/payments`** (atomic, `Idempotency-Key`), never the two-step `/finance/payments` + `/allocations`: a failed second call leaves money out with no payable closed. Generate the key once per sheet open and keep it for retries; guard the tap with a synchronous ref.
- **`GET /purchasing/summary` needs ISO `from` and `to`** (400 otherwise). Money fields on rows are decimal strings; run them through `num()` once.
- **`POST /settings/suppliers` needs `settings.update`, not `purchasing.create`.** Offer "New supplier" only with the former.
- **HEALTH and BREEDING expenses are posted by other modules.** Voiding them from Purchasing voids the document but not the source record; mobile hides Void for them.
- **Two sessions edit `nav-config.ts` and `messages.ts` at once** (Purchasing and Feed Formulator). Put both in `shared` in the claim and rebase carefully: insert, never reorder.
- **GateGuard (harness hook) denies the first Write of each new file path.** State importers/callers, the API and data shapes, and the user's instruction, then retry; the retry passes.
- **A `|` in a jest `-t` or `--testNamePattern` regex breaks under cmd.** Run jest through PowerShell or use one pattern per run.
- **Expo Go shows `Cannot find native module 'ExpoApplication'` once at start** (expo-notifications). Dismiss it; not an app bug.
## 2026-12-21, Claude Code session (T-20261221-galib-05, group target)

- **`ALTER TYPE ... ADD VALUE` and a CHECK using the new value cannot share a transaction.** Compare `"targetType"::text = 'GROUP'` in the CHECK, and apply the hand-written SQL with `prisma db execute`, then `prisma migrate resolve --applied <name>`.
- **Do not run `prisma format` on the multi-file schema:** it rewrites unrelated files. Hand-edit and `prisma validate`.
- **Count group members through `AnimalGroupMember` joined to the active herd, and filter the group's own `deletedAt`.** A member row survives its soft-deleted group, so without the filter a removed group still fed its old cows.
- **A group recipe scales stock by headcount.** Per-cow amounts times current members for stock draws and cost; the breakdown table gets one row per member. Read membership at feed time, never store it.


### 2026-12-21 purchase payment status (T-20261221-galib-04)
- A `Payable` holds only the unpaid remainder, so what was paid at the counter is `purchase.totalAmount - payable.totalAmount`; it is not stored. Status code that looks only at allocations calls a part-paid purchase UNPAID. Prisma cannot compare two columns in a `where`, so the `?paymentStatus=` filter looks the up-front-paid ids up with one raw query. When you change status semantics, grep the e2e specs for the old status too: three older specs asserted `UNPAID` for a part-paid purchase.
- `pnpm exec jest --config ./test/jest-e2e.json` inside a `.claude` worktree: pass `--testRegex`, not `--testMatch` (they cannot be combined), or name the spec files as positional patterns.

## 2026-12-21, Claude Code session (T-20261221-galib-06, first real deploy of sha-d93e6e8)

Full routine: `docs/operations/deployment-dev-phase.md`.

- **A `dc` command without `IMAGE_TAG` runs the `latest` image already on the server, not the release you just deployed.** `deploy.sh` exports `IMAGE_TAG` only inside its own process. Running the backfill by hand with a bare `dc run ... migrate ...` used the old `latest` migrator image, which has no `backfill-starter-feed-items.ts`, and failed with `Cannot find module './backfill-starter-feed-items.ts'`. Fix: prefix `IMAGE_TAG=sha-<7>` on every manual `dc` command that uses an app image.
- **`dc` is not a program.** It is a shorthand for `docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml`, and an alias is lost at the next login. Create `~/bin/dc` once, run it from `~/rakhal`.
- **`backup list` printing `== daily ==` and nothing else means the bucket has no daily backups.** It was empty on 2026-12-21, so `deploy.sh`'s pre-deploy backup could not be trusted. Before a release with a destructive migration, either fix the R2 backup or take a local `pg_dump -Fc` to the server disk and verify it with `pg_restore --list`.
- **Check what the deploy changes against the live version, not against `main`.** The live tag (`.deploy/current`) can be weeks behind `main`: diff migrations, `.env.*.example`, compose, Docker and deploy scripts from the live sha to the new one before deploying.
- **A migration that drops tables cannot be rolled back by `rollback.sh`.** Prefer two releases (add, then drop). If it ships in one, a verified dump is the only way back.
- **A data backfill that existing rows need is not part of `deploy.sh`.** It must be named in the PR description and run by hand with the pinned tag (idempotent, safe to run twice).

## 2026-12-22, Claude Code session (T-20261222-galib-02, Record Purchase layout)

- **Two buttons in a footer row can end up different heights when one label wraps.** Mobile `Button` sets `minHeight` only, and each sits in its own `flex: 1` wrapper, so a longer Bangla label (the Save button) grows alone. Give the wrapper `flexDirection: 'row'` and pass `grow` to `Button` (`flexGrow: 1` + `alignSelf: 'stretch'`) so both fill the tallest one. On web, give both buttons the same `h-12`, border and `w-full` in a `grid-cols-2`.
- **A flex column that scrolls squashes a child that has its own scroller.** A horizontal scroll strip inside the web sheet body collapsed to a few pixels until it got `shrink-0`.

## 2026-12-22, Claude Code session (T-20261222-galib-07, focus ring clipped in sheets)

- **A `ScrollView` clips the 4dp focus ring of its edge controls** (2dp gap + 2dp ring, `components/internal/focus-ring.ts`). In `PurchasingSheetFrame` the body scroller now bleeds 4dp past the sheet padding (`marginHorizontal: -4`) and pads its content back (`paddingHorizontal` and `paddingTop` 4). Any new scroller holding inputs or buttons needs the same room.

## 2026-12-22, Claude Code session (T-20261222-galib-06, Bangla button label cut off)

- **On Android a button label can show only its first words while the string is complete.** `uiautomator dump` (`adb shell uiautomator dump /sdcard/ui.xml`, with `MSYS_NO_PATHCONV=1` in Git Bash) showed the full text in the `TextView`, in a box exactly as wide as the one-line measure. The real layout came out a hair narrower, wrapped the last word, and the one-line box never drew it. Never size a Bangla label box to its measured text: let it take the free width (`flexGrow: 1`, as `Button` does now). `textBreakStrategy="simple"` makes it worse (it cut "বাতিল" mid-word), and a lighter font weight only hides it for some strings.
- **Expo Go keeps an older bundle after a `git pull` on the Metro checkout.** Force-stop `host.exp.exponent` and reopen the `exp://` link; the app asks you to sign in again.

## 2026-12-22, Claude Code session (T-20261222-galib-09, compact Button regression)

- **`flexGrow` on a Button label expands a content-sized button.** The fix for cut-off Bangla labels (T-20261222-galib-06) grew every label; the `fullWidth={false}` header button on the purchasing screen then filled its row and hid the title. The label now grows only when the button has a definite width (`fullWidth` or `grow`). After a change to a shared primitive, look at its content-sized uses on the emulator, not only the screen you were fixing.

## 2026-12-22, Claude Code session (T-20261222-galib-13, sales API for mobile)

- **API unit tests in a `.claude/worktrees/` checkout find nothing by default**, same as mobile jest. Run them with `pnpm exec jest --ci --testMatch "**/src/**/*.spec.ts" "**/test/architecture.spec.ts"` (not `--testRegex`, the config already sets `testMatch`). For e2e, name the spec files as positional patterns (`jest --config ./test/jest-e2e.json --runInBand <name> <name>`), never an alternation with `|` from this shell.
- **A new worktree has no `node_modules`.** Junction the main checkout's `node_modules` (root, `apps/api`, `packages/*`) and copy `apps/api/.env` only to run locally; delete the `.env` before committing. Use `pnpm.cmd --config.verify-deps-before-run=false exec ...` so pnpm does not try to purge the junction.
- **`node scripts/work.mjs claim` run from inside a worktree via a relative path (`../../../scripts/...`) used the main checkout's claims dir** and said "no claim file". Run `node scripts/work.mjs ...` from the worktree root, or edit the `status:` line by hand.
- **Receivable and payment amounts are Prisma `Decimal` columns and reach the client as strings.** The web `ReceivableSummary` type says `number`; the generated mobile client types are the truth.

## 2026-12-22, Claude Code session (T-20261222-galib-10, header title at 200% font)

- **A `flex: 1` title next to a button breaks mid-word at 200% font scale.** `flexShrink: 1` on the title was not enough to make a wrapping row move the button: Yoga shrank the title (to 227px, "Purch / asing") before wrapping. The purchasing header row now uses `flexWrap: 'wrap'` with a title that has `flexShrink: 0, maxWidth: '100%'`, so the button drops to its own line. Check headers with a title and an action at 200% before you ship them; other screens (for example Recipes) use the same pattern and were not changed.
- **Expo Go can show a stale bundle after a force-stop and relaunch too.** If the screen is pixel-identical after an edit, run `uiautomator dump` for bounds and relaunch once more before concluding the change did nothing.

## 2026-12-23, Claude Code session (T-20261222-galib-14, Home and Milk at 200% font)

- **Text laid over a fixed-aspect image cannot grow.** The Home hero put the weather chip, "Total Cattle" and the Disposed chip on `home-banner.png` (fixed `aspectRatio`). At 200% the text was taller than the picture and overlapped the subtitle and the card edge. At `fontScale >= 1.35` the text now takes its own height and the picture sits below it (`HeroFrame`). Text over a fixed-size background needs a large-font branch.
- **Equal-width `flex: 1` chips truncate ("Morni..") at 200%.** The Milk session chips and date card now wrap (two chips per row, date label up to two lines) when `fontScale >= 1.35`. Same threshold as the Home tile grid.

## 2026-12-23, Claude Code session (T-20261222-galib-15, Home hero in dark theme at large font)

- **A fix that moves text off a picture changes which colour it needs.** The Home hero text used `colorsLight.foreground` because it sat on a light picture. After #205 stacked it above the picture at large font, "Total Cattle" and the count were dark on the dark page and invisible. I only checked light theme before merging; the emulator check in dark caught it. Text that leaves its background follows the theme (`colors.foreground`); the chips keep their own light fill and light text. Check dark theme whenever a layout change moves text onto a different background.

## 2026-12-22, Claude Code session (T-20261222-galib-11, feed plans segment)

- **`work.mjs claim` needs the claim file to exist first, and `check` needs `--base origin/develop` in a worktree.** `claim <id>` only edits an existing file (create it with placeholder agent/harness/branch, commit, then claim). Plain `check --no-network` compared against `main` and printed 17 false errors; `node scripts/work.mjs check --no-network --base origin/develop` is the real result.
- **RNTL 14.1: `await` every `fireEvent.press` in a test that opens several sheets.** An un-awaited press left the act scope open and later `waitFor`s timed out at `mount()` (`screen.toJSON()` null); awaiting each press and an `await act(async () => {})` in `afterEach` fixed all five failures at once.
- **A confirm button and the sheet title can share a label ("Archive").** `getByText` then finds two; press the last one (`getAllByText(...).at(-1)`) or give the button a testID.
- **A plan line can be a prepared recipe with no local nutrition, so plan fit comes from `POST /feed/plans/preview-fit`, not from local maths.** Minerals arrive in kg, the grid shows grams (x1000).
- **A `justifyContent: 'space-between'` row of "title + add button" runs the button off the screen at 200% font or in Bangla.** Give the row `flexWrap: 'wrap'` with `columnGap`/`rowGap` so the button drops under the title. Two-per-row tiles (`width: '48%'`) break titles mid-word at large font: use `shouldStack(fontScale)` to make them full width, and let KPI labels take 2 lines there instead of `numberOfLines={1}`. Audit each screen at 200% in en and bn, light and dark, before calling a header done.

## 2026-12-23, Claude Code session (T-20261223-galib-01, sales UX)

- **Render a picker sheet beside the form sheet, not inside its body.** A `SheetModal` placed in the children of another sheet's scroller sits under that `ScrollView` in the tree, so footer checks (`hasScrollAncestor`) fail for the inner sheet. Keep only the `SelectRow` in the body and mount the picker as a sibling.

## 2026-12-24, Claude Code (T-20261224-galib-01)

- **API unit jest finds only the architecture spec inside a worktree under `.claude/`.** `pnpm exec jest` in
  `apps/api` reports 1 suite / 5 tests and looks green. Fix:
  `pnpm exec jest --testMatch "**/*.spec.ts" "**/!(*.e2e-spec).spec.ts"`.

## 2026-12-24, Claude Code (T-20261224-galib-06, mobile Finance)

- **`useSafeFocusEffect` runs on EVERY render under Jest** (it falls back to `useEffect` with no dependency list). A focus callback that sets state (a refresh) loops for ever and the tests only time out. Use expo-router's `useFocusEffect` for that and mock it in the test.
- **There is one emulator and several sessions drive it** (force-stop, font scale, dark theme, their own Metro port). Check `adb logcat -d -s adbd:I` for other sessions' `am` / `input` commands before you tap, and check the screenshot shows your own app.

## 2026-12-24, Claude Code (T-20261224-galib-01, Finance device check)

- **A hand-written fixture can hide a wrong payload shape.** Purchasing KPI tiles show 0 on the device while Jest is green: the fixture has plain numbers, the API sends `{current, previous, changePct}`. Copy test payloads from a real response.

## 2026-12-24, Claude Code (T-20261224-galib-07)

- **`format.number` / `numberSafe` round to whole numbers unless told otherwise.** 4.5 L received read as
  "5 L" next to "1 L less than sent". Pass `{ fractionDigits: 2 }` for litres. Component tests with whole-litre
  fixtures do not show it.

## 2026-12-24, Claude Code (T4)

- **`POST /health/cases` creates the case but no `AnimalEvent`, so a report sent there never shows in the animal timeline or Events history.** Send sickness through `POST /cattle/{id}/events` with `type: ILLNESS`, which creates both. Before moving a write to another route, compare what each route creates.

## 2026-12-24, claude-code (e2e cleanup guard)

- **An unset id in a Prisma filter matches every row.** An `afterAll` after a failed `beforeAll` removed every `FarmMember` row in a dev DB. `createTestApp()` now makes `deleteMany`/`updateMany` throw on a missing or `undefined` filter (raw SQL and `$transaction` callbacks are not covered). One Jest process also runs out of heap on the full suite: use `pnpm test:e2e --shard=1/10` ... `10/10`.

## 2026-12-24, Claude Code (T-20261224-galib-09)

- **A `SheetModal` does not move for the Android keyboard, so fields low in a long form are typed blind.** Jest cannot see this; type into the lowest field on the emulator. `ProtocolFormSheet` handles it locally: `scrollable={false}`, its own `ScrollView`, and a spacer of the keyboard height under it.

## 2026-12-24, Claude Code (T4-FIX)

- **Android can cut off a wrapped badge label** ("Awaiting" for "Awaiting treatment") at 100% and 200% font; the box is sized for the whole label. `textBreakStrategy="simple"` did not help; pass `singleLine` for a short status word. Jest cannot see this; look on the device.
- **A cached list that says "Synced" can still be empty.** A farm with over 10,000 animals needs more than 100 pages: the old page guard threw, and page 101 is also rate limited (100 requests a minute per route). `pullEntity` now waits out the 429.

## 2026-12-24, claude-code (activity log hash chain)

- **Read-then-insert chaining needs a lock, and `@default(now())` is the wrong order key under one.** Concurrent `record()` calls forked the chain (20 writes, 7 distinct `prevHash`). Postgres `now()` is the transaction start time, so a writer that waited for the lock can still sort before the row it chained to: set `createdAt` in code, after the lock, strictly increasing. Chains forked before the fix still fail `verify-chain`.

## 2026-12-24, claude-code (full e2e run wiped dev memberships)

- **`deleteMany({ where: { userId: undefined } })` deletes every row.** `notification-scheduler.e2e-spec.ts` `beforeAll` threw (`Could not generate a unique farm slug`, the dev DB is full of throwaway farms), then `afterAll` ran `farmMember.deleteMany` with an unset id and removed all memberships in the dev DB (demo logins then fail with "No farms for ..."). Guard every cleanup on the id being set. Not fixed yet; do not run the full suite against a dev DB you care about.

## 2026-12-24, claude-code (mobile activity log)

- **A `flexWrap: 'wrap'` row inside a `FlatList` header can keep the height of two lines after a second item appears**, leaving a blank gap above the list (seen on the Pixel 8, not in Jest). Fix: do not wrap a row whose items fit; check the header on the device after a filter adds a button.

## 2026-12-24, Claude Code (T-20261224-galib-15)

- **An Android `Modal` does not resize for the keyboard**, so a bottom sheet with an input sits completely behind it and Jest cannot see that. `SheetModal` now lifts itself; do not add a keyboard spacer inside a sheet.

## 2026-12-24, Claude Code (T-20261224-galib-13)

- **The Bangla clip also hits a regular-weight label that may shrink.** `InfoLine` painted "পরিশোধের" for
  "পরিশোধের তারিখ" at normal font (fine at 200%, after a fresh relaunch, accessibility tree complete).
  `flexGrow: 1` on the label (keeping `flexShrink: 1`) fixed it. Do not use `flex: 1` there: a long value
  then squeezes the label to one glyph per line.

## 2026-12-24, Claude Code (T4-S2)

- **A Prisma `Decimal` reaches the app as a string.** A parser that accepts only numbers drops the value with no error (health update temperature). Accept both, and put a string in the test fixture.

## 2026-12-26, Claude Code session (T-20261224-galib-16, FilterChips Bangla clip)

- **A chip label that must never wrap needs `numberOfLines={1}`.** Without it Android drew a Bangla label from what looked like a stale wrapped layout: the chip was full width and the last word was missing ("নজর দিন" showed as "নজর"). The clip was seen after switching the language in the running app. A Jest test can only pin the prop; check the drawing on the emulator.

## 2026-12-26, Claude Code session (T-20261226-galib-03, milk session leak)

- **Unsaved input state must be keyed by everything the field is keyed by.** Milk kept typed litres per cow AND per cow+session; the per-cow map applied to whichever session was selected, so Morning 10 L appeared under Evening and Save could write it there. Keep one map keyed by cow+session.

## 2026-12-26, Claude Code session (T-20261226-galib-04, sync card at large font)

- **Expo Go can run another session's cached bundle while the URL says your Metro.** After `am start exp://<ip>:<port>` the screen showed an unmerged section from another worktree; Reload gave `java.io.IOException: Failed to download remote update`. Before judging a fix, prove the bundle is yours: a temporary `console.log` in the edited screen must appear in your Metro terminal. Requesting the manifest's `launchAsset` URL with `curl` once and then relaunching loaded it.
- **A title and a `StatusBadge` in one `space-between` row break at 200% in Bangla** (title cut, badge past the card). Stack them when `shouldStack(fontScale)`; `flexWrap` for normal size.

## 2026-12-26, Claude Code (T-20261226-galib-01)

- **A page (not a sheet) is not resized for the Android keyboard either** (edge to edge). `KeyboardRoom` pads the tab area and animal page; a scrolling screen with inputs low down also needs `useScrollToFocused(ref)`, because Android only scrolls part of the way. `KeyboardAvoidingView` with `behavior={undefined}` does nothing on Android.
- **`measureInWindow` leaves out the status bar on Android, the keyboard's `screenY` does not.** Use `measure` (`pageY`) when comparing a view with the keyboard.

## 2026-12-26, Claude Code (T-20261226-galib-05)

- **A wrapper View around an input and its buttons must be allowed to shrink** (`flexShrink: 1`, `minWidth: 0`). Without it the minus button of a step pair was pushed off the card on feed lines. Jest does not lay out, so check every row that uses the component on a device, and search for every screen with the same control before calling a layout change done (the Log Milk sheet was missed).

## 2026-12-26, Claude Code (T-20261226-galib-07)

- **Scroll a focused input against the list's visible height, not the keyboard alone.** RN's `scrollResponderScrollNativeHandleToKeyboard` assumes the list ends at the keyboard top and overshot to the end of the Milk list.
- **Android runs its own minimal scroll to the focused input**, which can land after yours and leave the box edge hidden. A 100 ms delay lost that race in some runs; 350 ms did not in six. Repeat a keyboard check several times.
- **A blind `adb input tap` low on the Milk page can press Save**, which queues `milk.submit` even with no litres. Screenshot first, and never tap where a footer button can appear.
- 2026-12-27 (T4-S4): after `am force-stop`, the deep link can land on the Android launcher. Blind `adb input tap` there opened Google Lens and uploaded an old screenshot. Check `dumpsys window | grep mCurrentFocus` is `host.exp.exponent` before every tap.
- 2026-12-27 (T4-S4): hiding a form sheet (`visible={false}`) while a picker is open drops its scroll position. Keep the form visible and stack the picker over it.

## 2026-12-27, Claude Code session (T-20261226-galib-01, settings: reminders and roles)

- **A permission key can have more than one dot** (`cattle.event.void`, `milk.quality.read`). `buildCatalogue` split on every dot, so the role editor had no cell for them and saving a role silently dropped the grants. It now keeps the rest of the key as the action; the matrix spec checks every concrete key has a cell.
- **`@rakhal/api-client` had no `put`.** Added. A new verb goes in the client, never a bare `fetch`.
- **Content-sized checkbox chips drop the last Bangla word** ("ঘটনা লেখা" painted as "ঘটনা"). Give them a `flexBasis` (two per row) and the label `flex: 1`.

## 2026-12-27, Claude Code session (T-20261227-galib-02, "Tampering found" on Demo Farm)

- **Never edit an `ActivityLog` row on a shared farm in a test.** `timestamp` is part of the row hash, so the AQR trend spec's backdating made Demo Farm's chain badge red (29 rows). Run such specs on a throwaway farm.
- **`deleteThrowawayOwner` alone leaves a farm that registered an animal behind, silently** (every step swallows its error). Delete tasks, notifications and schedules, reproduction profiles, cattle, `FarmSubscription`, `FarmModuleSettings` and `Breed` first, then check the farm is gone.
- Demo Farm in an old dev DB stays "Tampering found": it also holds forks from before PR 227. That is old data, not a new bug.

## 2026-12-27, Claude Code session (T-20261227-galib-01, mobile subscription)

- **A replayed `POST /billing/checkout` can come back `PENDING` with no redirect URL.** That is a payment still open, not a failure. Watch that invoice's status, not the subscription: a trial farm's subscription looks fine even when the payment failed.

## 2026-12-27, Claude Code session (T-20261227-galib-09, recipe edit)

- **`loginAs(owner)` in the e2e helper can land on a leftover farm on the Free plan**, so every `feed.formulator` write answers 403 "Feature is not enabled" (also in specs that passed before). It takes the first of the owner's ~100 farms, and their membership dates are equal. In a new spec log in to the worker's farm: the worker belongs to Demo Farm only.
- **A `StatusBadge` can lose its last Bangla word at 200% font even in a wrap row** ("কনসেন্ট্রেট মিক্সার" painted as "কনসেন্ট্রেট"). Where it is not a status, use full-width text.

## 2026-12-27, Claude Code session (T-20261227-galib-10, computed AQR and scoreboard API)

- **A Jest name pattern also matches the folder of your worktree.** In `.claude/worktrees/aqr-rating`, `jest --config test/jest-e2e.json aqr-rating` ran all 229 e2e specs against the shared dev database and died at the 4 GB heap limit, skipping the cleanup of the spec it was in. Use a pattern that only a file can match (`"[\\/]aqr-rating\.e2e-spec"`) or `--runTestsByPath`. For the whole suite start a new process every 20 files.
- **`work.mjs next-id` can return an ID that is already on `develop`**, and writing the claim file then overwrites another task's claim. Check `git ls-tree --name-only origin/develop docs/work/claims/` before you create the file.
- **Closing a health case also sets `deletedAt`.** `closedDate` null together with `deletedAt` means the case was removed as a mistake; both set means it was closed. Anything that looks back at past sickness must not filter on `deletedAt: null`.
- **Never keep a rating as a running total.** The old AQR added points per event: it could not fade, could not be undone in the right order, and raced. Compute it from the records (ADR-009) so a refresh can run any time and a deleted record fixes the score by itself.
- **`gen:openapi` can reorder enum values you never touched.** The order comes from TypeScript's union order, which moves when source files change. It is the same on every run of the same source, so commit it.
- **`MilkLogEntry.logDate` is not always midnight.** Older rows carry a time of day, so grouping by the raw column counted one day several times ("53 of 30 days logged"). Group by `date_trunc('day', "logDate")` and use an exclusive upper bound. Synthetic midnight rows in a test hide this; the e2e spec now writes evening rows at 08:00.
- **The e2e helper `loginAs` now picks Demo Farm when the user belongs to it** (see T-20261227-galib-09 for the old trap).

## 2026-12-28, Claude Code session (T-20261228-galib-01, one network message per screen)

- **Two loaders on one screen give two error blocks.** The Scoreboard header and list each drew `ErrorState`, so with the API down the owner saw two "Try again" buttons. Draw one for the screen and let its retry reload both. Component tests that fail one request at a time do not catch it: fail all of them.

## 2026-12-28, Claude Code session (T-20261228-galib-02, web settings)

- **A query the app shell already cached makes the server render and the first client render differ** (React #418, seen on the billing plan card). The server has no data, the client does. Render the loading state until mounted.

## 2026-12-28, Claude Code session (T-20261228-galib-03, Scoreboard stage)

- **An `Svg` with `height="100%"` behind growing content keeps its first height.** The header grew when the summary arrived and the backdrop stopped halfway. Put the fill on a plain absolute `View` and give the `Svg` a fixed height.
- **A podium aligned to the bottom lets the longest name win.** With `alignItems: 'flex-end'` a long name lifted third place above second. Align to the top with a fixed offset per place.
- **Check that Expo Go is in front before a scripted tap.** When the app had not loaded, taps opened the launcher's Google app. Wait for a known testID in the `uiautomator` dump first.
- **The API unit tests also find almost nothing in a worktree under `.claude/`.** `pnpm exec jest` in `apps/api` ran 1 suite of 164 and said "passed". Use `--testMatch "**/src/**/*.spec.ts" "**/test/architecture.spec.ts"` and look at the suite count.
- **A generated ID must not go through `t()`.** `useBoardText` turns digits into Bangla ones, and nobody can type such an ID back. Join it to the translated text.
- **Checking a column default on a database with a helper trigger proves nothing.** Turn the trigger off before the e2e run.

## 2026-12-28, Claude Code session (T-20261228-galib-08, mobile animal photo)

- **React Native's `{ uri, name, type }` file part does not upload on Expo SDK 58.** The global `fetch` is `expo/fetch`, which only takes strings, `Blob`s or objects with `bytes()` and throws `Unsupported FormDataPart implementation` otherwise. Append `new File(uri)` from `expo-file-system`. A Jest fake `fetch` cannot see this.
- **`GET /cattle/:id/profile` has no `profile_photo`.** The photo comes from `GET /cattle/:id` (full and thumb) and `GET /cattle` (thumb).


## 2026-12-28, Claude Code (T-20261228-galib-09)

- **A tab screen is already shrunk by Android for the keyboard; `KeyboardRoom` there adds the room a second time.** On the Milk tab it left a half-screen gap and hid the focused input. Keep a footer in normal flow and check with the keyboard open on a device.

## 2026-12-29, Claude Code (T-20261229-galib-03)

- **A `kick({ pull: true })` that arrived while the engine was only sending was thrown away** (the pass cleared the flag though it never pulled), so fresh server values waited for the 5-minute interval. Clear a request flag only where the request is served.
- **The toast is at the app root, so no page keyboard handling moves it.** Android draws edge to edge: anything pinned to the bottom must add the keyboard height itself.
- **Check which worktree the running API and Metro come from before judging a fix.** A `dist` built before the merge kept showing the old behaviour.

## 2026-12-29, Claude Code (T-20261229-galib-01)

- **The fog under a sticky header is 16 dp of overlay on the list, so the first row needs its own gap.** Put 8 dp (the Animals page gap) on the first row, not inside the sticky block, or the fog moves down with it. FlatList: wrap rows in FirstRowGap. SectionList: SectionSeparatorComponent.

## 2026-12-29, Claude Code (RPTM2)

- **Expo Go shares its session storage between worktrees of the same app.** Loading a worktree bundle can open it under an account someone else signed in with, pointed at your API. Look at the signed-in account before you do anything.
- **A request timeout must cover the body read, not only `fetch`.** Expo's `fetch` resolves at the response headers, so a stalled download never ended.

## 2026-12-29, Claude Code (UI25)

- **A `PanResponder` inside an RN `Modal` that claims only on move never fires on empty space.** `Modal` claims every touch at start (`Modal.js`, `_shouldSetResponder`), and views below the responder are not asked on move. Claim with `onStartShouldSetPanResponder` too; deeper pressables still get taps. Jest tests that call the config directly cannot see this.
- **`hitSlop` cannot make a small control reach 48 dp if its parent is the same size.** Android clips the touch area at the parent's bounds, so give the control a real 48 dp box. Jest does not show this; tap just outside the box on a device.

## 2026-12-29, Claude Code (E2E-FARMS)

- **A test that picks "any farm that is not mine" writes into a real user's farm.** `farm.findFirst({ where: { id: { not: owner.farmId } } })` has no order and the dev database holds real farms. For a foreign-tenant row, use `createThrowawayOwner` and delete it in `finally`.
- **`deleteThrowawayOwner` swallows errors, so a blocked delete leaves the farm behind in silence.** A restrict foreign key is enough (`Breed` and `FarmSubscription` are seeded with every farm). Count farms before and after a run; delete your spec's own domain rows before calling the helper.

## 2026-12-30, Claude Code (T4-S3)

- **A `StatusBadge` inside a pressable card is not part of the card's Android label.** `uiautomator dump` showed a round card as name and date only, with "Late steps: 2" missing, so TalkBack would not say it was late. Give the pressable an explicit `accessibilityLabel` that includes what the badge says, and pin it in Jest.

## 2026-12-30, Claude Code (E2E-TEARDOWN)

- **E2e teardown goes through `purgeTestAccounts` (`apps/api/test/utils/purge.ts`), never `prisma.farm.delete(...).catch()`.** It follows the database's foreign keys and throws when it cannot delete; the swallowed version left about 50 farms and 100 users per full run. A new spec that creates a user or a farm passes the ids to it (or calls `deleteThrowawayOwner`).
- **Only one e2e run at a time can prove counts.** The dev database is shared by every worktree, so another session's run (on a branch without this fix) adds rows during yours.

## 2026-12-30, Claude Code (T-20261230-galib-05)

- **`sync.list()` returns this user's outbox rows for every farm; only the sender filters by farm.** The Milk screen showed a session as submitted, and reused litres, from another farm. A screen that shows one farm must filter rows by `farmId`. The "Saved on this phone" sheet keeps showing all of them on purpose.

## 2026-12-30, Claude Code (T-20261230-galib-10)

- **Android shows the cursor but no keyboard when `focus()` runs on an input that is still zero width** (an input inside a view that is animating open). Focus it after the animation. Jest passes either way: check `adb shell dumpsys input_method | grep mInputShown` on the emulator.

## 2026-12-30, Claude Code (T-20261230-galib-11)

- **Filled (primary) buttons are for the action a screen is used for most** (owner and their UX designer). A rare action such as "add animal" on a list looks like its neighbours (border, no fill): a fill there pulls the eye away from the data and pushes people towards something they seldom need. Before filling a button ask how often it is pressed on that screen; if not often, do not fill it.
- **Every open and close is animated, both ways, on the native driver** (`transform`, `opacity`). A width animation runs on the JS thread and jumps to the end when a list re-renders in the same moment: on a phone it looks like no animation at all, and Jest cannot see it. Ease-out, about 250 ms in and 180 ms out, none with reduce motion. Check by recording the emulator and looking at the frames, not at before and after screenshots.
- **Do not swap a control back in when a closing animation ends** inside a list header: the header re-renders late and a half-faded leftover shows. Keep the resting control mounted underneath and crossfade with the same animated value.

## 2026-12-30, Claude Code (T-20261230-galib-14)

- **A loading skeleton must not replace the block that holds a search box.** A search or filter change refetches; swapping the list for a skeleton rebuilds the box and the keyboard closes. Show the skeleton only for a new category or a retry, or keep it inside the list (`ListEmptyComponent`). A test only catches it when the response is held open: return a promise that never settles from the fake handler.

## 2026-12-31, Claude Code (T-20261231-galib-06)

- **A `loadingMore` state does not stop `onEndReached` asking for the same page twice.** A fast fling calls the handler again before React renders, and a late call still holds the old cursor: the same page arrived 2 to 4 times (duplicate keys, repeated cards). Keep the cursor already asked for in a ref, clear it on failure and on reload, and drop rows already shown when appending. Test by taking the list's `onEndReached` prop and calling it several times in one `act`.

## 2026-12-31, Claude Code (T-20261231-galib-05)

- **Test a course through its final dose.** The last dose closes the case and also sets `deletedAt`, so every read that filtered `deletedAt: null` dropped the animal: a fully recorded course was in neither Running nor Finished (grid 404), and cancelling a part-recorded one left the finished animal's dose, cost and milk/meat hold in place. Tests that stop after the first of several doses never see it. A read about a course uses `KEPT_CASE` (`apps/api/src/modules/health/application/case-scope.ts`): only a case removed as a mistake has `deletedAt` and no `closedDate`.

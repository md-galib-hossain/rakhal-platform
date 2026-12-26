# Running the mobile app on the Android emulator (Windows)

Verified 2026-11-15 on a Pixel 8 AVD (Android 17 image, Expo Go for SDK 58) against the local API.

## 1. Backend
1. Docker Desktop up with Postgres and Redis (`rakhal-postgres`, `rakhal-redis`), demo data seeded (`pnpm seed` in `apps/api`).
2. `apps/api/.env` present (gitignored). In a git worktree copy it from the main checkout; drop a placeholder `SENTRY_DSN=https://<key>@...` line if the shell chokes on it.
3. `pnpm start:dev` in `apps/api`. It listens on `PORT` from `.env` (5005 in the maintainer's setup, 5000 is the code default). Check `http://localhost:<port>/health`.
4. Demo accounts (from `apps/api/prisma/seed.ts:92-97`): `owner@demo.rakhal.test` / `DemoPass123`, `manager@demo.rakhal.test` / `ManagerPass123`, `worker@demo.rakhal.test` and `worker2@demo.rakhal.test` / `WorkerPass123`. The demo owner has many leftover `E2E ...` farms, so the farm picker is long. Repeated wrong passwords lock an account for 15 minutes (`User.lockedUntil`); switch to `worker2` or wait.

### 1a. Which Postgres is which (the "invisible data" trap)
Verified 2026-12-09. `apps/api/.env` DATABASE_URL points at `localhost:5432/rakhal-dev-local`, and that is the
**Docker container** `rakhal-postgres` (`docker ps` shows it publishing `0.0.0.0:5432->5432`; the container is
created with `POSTGRES_DB=rakhal-dev-local`). The dev API, `pnpm seed` and the whole e2e suite all read that
same `.env`, so they all share this one database.

The trap: a machine can end up with **two** local Postgres instances (e.g. a standalone Windows Postgres
service alongside the Docker one). Seeding or inserting rows into the wrong instance is completely invisible
to the API — the symptom is not a connection error but "missing" data everywhere: the e2e harness throws
"did you run pnpm seed?", demo farms look empty, e2e fails en masse, even though the other instance holds
the rows.

How to check before seeding or debugging:
- `docker ps` — is `rakhal-postgres` up, and which host port does it publish?
- `netstat -ano | findstr :<port>` — which PID actually listens on the port from `.env`?
- `docker exec rakhal-postgres psql -U postgres -d rakhal-dev-local -c "select 1"` — the container answers on
  the published port.

Compare against the host and port in `apps/api/.env`; those two must match, and a row just inserted must be
visible through the same URL.

## 2. Metro / Expo Go
```bash
cd apps/mobile
EXPO_PUBLIC_API_PORT=5005 pnpm exec expo start --android   # API on 5005; omit when the API uses 5000
```
- In development the API address is derived from the Metro host (Expo's `hostUri`) plus `EXPO_PUBLIC_API_PORT` (default 5000). Set `EXPO_PUBLIC_API_BASE_URL` to override it completely (required for a release build).
- Do **not** rely on `10.0.2.2`: on the Pixel 8 / Android 17 emulator, Expo Go requests to it hung until the app's 20 s timeout although Chrome in the same emulator reached the same address. The LAN address of the machine worked.
- First launch downloads Expo Go to the emulator. A second `expo start` needs port 8081 free (kill the old Metro with `taskkill /PID <pid> /T /F`).
- `pnpm dev:mobile` fails with `Cannot find module 'https-proxy-agent'` (stack through `metro-cache`) after pulling: a link in `node_modules` is dangling (`.pnpm/metro-cache@.../node_modules/https-proxy-agent` points at `https-proxy-agent@7.0.6`, the installed folder is `https-proxy-agent@7.0.6_supports-color@10.2.2`) and `pnpm install` says "Already up to date" without repairing it. Re-point that one junction, or delete `node_modules` and run `pnpm install` (stop the API first, it runs from the same `node_modules`). A "Unable to deserialize cloned data" line from Metro's file-map cache is harmless.

## 2b. Emulator quirks seen
- An emulator stuck on the Google logo with `Can't find service: package` from `adb shell` never finishes booting: `adb emu kill`, then `emulator -avd Pixel_8 -no-snapshot-load` (a cold boot was ready in about a minute).
- After `am force-stop host.exp.exponent` the first `am start -a android.intent.action.VIEW -d exp://<host>:8081 host.exp.exponent` sometimes shows the launcher instead of the app; run it again.
- Pressing Back with the keyboard already hidden leaves the app.
- Git Bash rewrites `/sdcard/...` arguments; use `MSYS_NO_PATHCONV=1` for `adb pull`/`uiautomator dump`.

## 2c. The real app: install the preview APK (no Metro, no QR code)
Use this to run Rakhal like an owner would: a standalone APK with the JavaScript bundled inside, talking to the production API. **Do not hand the owner a `development` build for this**: that profile is a dev client, it opens a launcher that asks for a Metro server or a QR code, and it is only for debugging native code (push) against Metro.

| EAS profile | What it is | Needs Metro / QR | API |
|---|---|---|---|
| `preview` | standalone APK, bundled JS (this section) | no | `https://api.rakhal.app/api/v1` (set in `eas.json`; `EXPO_PUBLIC_API_PORT` is ignored) |
| `development` | dev client (`developmentClient: true`, `expo-dev-client`) | yes | derived from the Metro host |

Build (cloud, free tier; D4: billing is not approved, so when the free queue or limits are hit build locally instead, never pay). `eas-cli` is not a repo dependency; use `npx`. You must be logged in to the owner's Expo account (`npx eas-cli@latest whoami`):
```powershell
cd apps/mobile
npx eas-cli@latest build --platform android --profile preview --non-interactive --no-wait
```
- It prints a build page URL (`https://expo.dev/accounts/mdgalibhossain/projects/rakhal/builds/<id>`). When the status is "finished" the page has the APK link and a QR code: open it on the phone (or the emulator's browser) and install. `npx eas-cli@latest build:view <id>` shows the status from the terminal.
- Build from a clean `develop`: EAS uploads the working copy, so uncommitted edits end up in the APK.
- Environment: the EAS file variable `GOOGLE_SERVICES_JSON` (Firebase client file, `app.config.ts` reads it) must exist in the environment the profile uses (`preview` -> environment `preview`). It is set for `development`, `preview` and `production`; check with `npx eas-cli@latest env:list preview`. Without it the build fails with Expo's own error. `GOOGLE_SERVICE_ACCOUNT_KEY` is an EAS secret; agents never read it (D8).
- Installing over an older preview APK keeps the data. Push needs a Google Play image on an emulator; the production API needs `FIREBASE_CREDENTIALS_PATH` to send a real push.
- Test accounts and data in this APK are whatever the production API has; the demo seed (`owner@demo.rakhal.test` ...) lives only in the local database. To test against the local API use Expo Go (section 2) or the dev client.

## 3. Checked on the device
Bangla and English sign-in, validation, wrong password, login by email, farm picker (login list and `GET /farms`), choosing a farm, session restore after a cold start, cold start with the API down (stays signed in), network error with retry, session revoked by the server (`logout-all`) showing "You were signed out", sign out, Android Back.
Not covered yet: login by username (no demo user has one), TalkBack, 200% font scale, dark theme, physical device, iOS.

## 4. Useful commands
```bash
adb exec-out screencap -p > screen.png                # screenshot
adb shell uiautomator dump /sdcard/ui.xml              # view bounds and text (check clipped labels)
adb shell input tap X Y ; adb shell input text "..."   # drive the UI
```

## 5. WP6 navigation shell, checked on the device (2026-11-15)
Header with the farm name (tap opens the farm picker) and a language toggle; five bottom tabs (Home, Cattle, Milk, Tasks, More) with the selected tab marked; Milk shows the "coming soon" state; More shows the account section (name, farm, change farm, sign out); Bangla labels render in full in the shell; killing the app on More and relaunching returns to More (last tab restored); Android Back from a tab goes to Home first.
Not covered on the device: a role without cattle/milk/task permission (the demo manager, worker and owner all hold them; hiding is covered by Jest), TalkBack, dark theme.

## 6. WP8b offline foundation, checked on the device (2026-11-15)
Header pill and sheet; `expo-sqlite` outbox and cache in Expo Go; the sync loop. How it was checked on the Pixel 8:
- Signed in as the demo owner: the pill reads **Synced** after the first pull (sheds, milk tanks, cattle, tasks).
- Dev builds only: **More > "Queue a test milk entry (dev)"** queues one harmless milk save (a day 400 days ahead, the first cached cow, `baseUpdatedAt: null`).
- **Offline:** `adb shell svc wifi disable` and `svc data disable`. The pill turns to **Offline** and, after queuing, **Offline, 1 pending**. Tapping it opens "Saved on this phone" with the entry and a "Waiting" badge.
- **Kill and restart with the queue on disk:** Expo Go cannot load the bundle with the phone's Wi-Fi off (it needs Metro), so test it with the phone connected and the **API stopped**: the pill still reads "Offline, 1 pending" on a cold start even though the profile has not loaded (the queue is found under the database owner).
- **Reconnect:** start the API again. The queued write is sent by itself (about 30 s retry), the pill returns to **Synced**, and the server holds exactly one milk row plus one `IdempotencyKey` row for the phone's UUID key (user and request hash recorded, response stored).
- Clean up afterwards: delete the test row (`MilkLogEntry` for that far-future day) and its key.
Not covered on the device: a conflict (needs two devices or a second login editing the same cow and day), a rejected entry, Bangla in the sheet, TalkBack, 200% font scale, dark theme, a physical device, iOS.

## 7. WP9 cattle list and detail (read only), checked on the device (2026-11-15)
Pixel 8 AVD, Expo Go, demo owner on Demo Farm (about 4 100 cached animals, far above the 500-animal target). Metro on 8082 because 8081 was taken by another worktree.
- **List:** Cattle tab reads the offline cache: count, "last updated", status badge (word + mark) per row, long tag numbers wrap.
- **Search:** typed with `adb shell input text` (tag fragments, lower case). Cache read: 3 to 31 ms for narrowed results, 45 to 145 ms for 4 000+ results. Keystroke to committed list in a **dev build**: 6 to 95 ms for under 100 results, 48 to 285 ms for about 275 rows, 250 to 490 ms for 1 000+ rows or when the list swaps from 4 113 rows. The exact 500-row case was not measured on a 500-animal farm (login throttling stopped the seeding at about 200 rows); numbers are a dev build, a release build is faster.
- **Detail:** tap a row: live `/profile` + `/overview` (milk average, score, status badges, family). A layout bug (header Back button stretched over the whole screen) was found here and fixed.
- **Offline:** Metro restarted with the API port pointing at nothing (the shared API on 5005 belongs to another worktree, so it was not stopped). Pill reads Offline; the list shows the saved animals with "Offline. Showing the list saved on this phone." and "Last updated"; detail shows the cached row with the offline notice.
- Not covered on the device: Bangla, dark theme, 200% font scale, TalkBack, a role without `cattle.read`, an empty farm, a physical device, a release build, a true 500-animal farm. Those paths are covered by Jest (Bangla, permission gate via the shared `PermissionGate` tests, empty / not-downloaded / no-match states).

## 8. WP10 offline milk log, checked on the device (2026-11-16)
Pixel 8 AVD (Android 17), Expo Go SDK 58, against local API on port 5005.
- **Milk tab:** Gated by `milk.read`, logging by `milk.log`. Renders date selector, clock-default session chips with accents (`MORNING`, `NOON`, `EVENING`, `NIGHT`), shed filter chips, cow cards with ghost yields (yesterday, 7d average), and stepper input (0 to 100 L, step 0.5).
- **Withholding lock:** Cows under medication withholding show red Withheld badge and stepper inputs are disabled.
- **Offline entry:** Stopped API server. Pill changed to `Offline, 2 pending`. Stepper yield updated to 1.0 L on `BD-0001 · Rupa` and persisted to SQLite outbox with status `Waiting` ("! অপেক্ষমাণ").
- **Persistence across kill & cold restart:** Forced stopped Expo Go (`am force-stop host.exp.exponent`) while API was stopped. Relaunched app. Relaunch restored straight to Milk tab: cow `BD-0001 · Rupa` rendered 1.0 L yield with status `Waiting` from SQLite outbox.
- **Reconnect & Sync:** Restarted API server. The engine automatically drained the outbox, sent the write with unique UUID `Idempotency-Key` headers (`bb1b92e5-4cfc-422d-b541-2deff1a38d90`), and recorded the `MilkLogEntry` and `IdempotencyKey` rows in PostgreSQL.
- **Conflict resolution ("Use mine"):** Newer server update triggered conflict. App displayed `Needs review` badge ("! যাচাই"). Opened `SyncSheet`: displayed conflict warning note with both "Keep saved version" ("সংরক্ষিত সংস্করণ রাখুন") and "Use mine" ("আমারটি ব্যবহার করুন") actions. Tapping "Use mine" enqueued with a new UUID key and server's `baseUpdatedAt`, cleanly syncing to Postgres with an ActivityLog record.
- **Both languages:** Verified in Bangla and English.
- Not covered on device: TalkBack, 200% font scale, dark theme, physical device, iOS.

## 9. Inventory write flows, checked on the device (2026-12-07)

Pixel 8 AVD, Expo Go SDK 58, API on 5005, Demo Farm (owner@demo.rakhal.test / DemoPass123). Metro from the task worktree; a changed branch needs a fresh bundle: `adb shell pm clear host.exp.exponent` then `adb shell am start -a android.intent.action.VIEW -d "exp://<LAN IP>:<port>" host.exp.exponent` (Continue on the first-run dev menu, then Reload). Force-stopping alone resumes a cached bundle.

Working recipe: `adb shell uiautomator dump /sdcard/ui.xml` + `adb pull` and parse bounds/testIDs (screenshots are optional); drive with `input tap`/`input text`; Enter blurs, Back closes the sheet; scroll from below the sticky header / at x1020 inside sheets.

Verified per slice (add/edit + permission-gated entry points; online-only, Save disabled offline):
- Medicine: create, edit, adjust stock (reasons exclude PURCHASE/SALE), detail actions; E2E test rows removed via API.
- Feed + equipment: create with the live ingredient picker; the pinned error summary + scroll-to-first-error was added after a device finding (Save "did nothing" because the error sat below the fold).
- Semen: tank create (capacity validation), batch create with "No tank" (Bangla tile codepoint-verified), batch edit assigning a tank (used-straw counter moved); rows deleted via API.
- Milk: create (SELLABLE, 500 L, 100 L seed, equipment echoes), edit (capacity 500?600, no volume field), adjust +50 COLLECTION and -20 ADJUSTMENT (130 L), over-removal rejection, set-primary (badge moved, action hidden on the primary row); DELETE archive via API and pull-to-refresh.
Not covered on device: worker-role gating, offline toggle (both jest-covered), TalkBack, dark theme, 200% font scale, iOS.

Cleanup: mobile login needs `X-Client: mobile` to return `refreshToken`; `POST /auth/refresh {refreshToken, farmId}` scopes the access token; then `DELETE` the test row. `GET /inventory/milk-tanks` takes no pagination params (`?limit=` 400s).

## Feed grid (T3 / WP11), checked on the device 2026-12-16
- Open: More, Feeding. Day navigation (Next day disabled on today), program chips from `sections`, one card per animal with planned kg, fit badge (icon + text), refusal stepper; sticky "Confirm as planned (n)".
- Confirm checked on the Pixel 8 emulator (Expo Go, API 5005, demo owner, Demo Farm, own test cows, plan and 50 kg hay): success (stock 50 to 44, saved banner with cost 60, animals "Already fed", button disabled, one distribution, refusal recorded); shortfall (server reason shown, typed refusals kept, nothing written); double tap (one distribution); offline via emulator Wi-Fi/data off (button disabled with reason); Bangla; dark. Test rows were voided/archived afterwards. Demo Farm has ~20 programs: the first (an E2E mixture, 8,560 animals) is preselected, so select your own chip before pressing Confirm.
- Not covered on device: 200% font scale, TalkBack, a worker-role account without `feed.distribution-log`.
- To test a confirm safely: use a farm you may change, create your own plan and stock, use a far-future date, then void the distribution (`POST /feed/grid/distributions/{id}/cattle/{itemId}/void`).

## When to run TalkBack
TalkBack reads strings, roles and focus order. It does not read colours or sizes, so a change to theme, font scale or layout does not change what it says (checked on the emulator six times on 2026-12-18; only the first, the missing surplus in a sheet row, found a gap).

- **Every PR (automatic):** the Jest test `FeedScreen screen-reader labels` pins the card strip and the sheet rows in English and Bangla, light and dark, at font scale 1 and 2. Add the same kind of test for any new screen whose labels are built from figures.
- **A PR that adds or changes a label, role, grouping, focus order or interactive control:** change the Jest expectation in the same PR, then run TalkBack on the emulator for that screen (one language, one theme, 1x font is enough) and say so in the PR.
- **A PR that only changes colour, spacing, font scale or layout:** a visual check (screenshot) is enough. No TalkBack.
- **Before `develop` is merged into `main` (release gate):** one pass over the release candidate, in Bangla at 200% font, dark theme: Home, Feeding (card strip, sheet), the bottom bar and More, one form screen with a validation error. Read the labels from `uiautomator dump` with TalkBack on, then swipe through the screen once by hand. Record the result and what was not covered in the release PR.
- Not covered by any of this: the spoken order of announcements (needs a person with TalkBack), and iOS VoiceOver.

## TalkBack pass: bottom bar and More expansion (by hand)
Not automatable here: `adb input` taps bypass TalkBack, and keyboard focus gets stuck on the Expo Go "Tools" button or TalkBack's own menu button (`adb root` is refused on the release emulator image). Run it with real swipes, on the emulator or a phone. Record pass/fail in the PR that changes the bar.

Setup: TalkBack on, app on the Home tab, English, 1x font. Use a dev client, or hide the Expo Go "Tools" button, so swipes are not caught by it.

Bar
1. Swipe right through the bar. Each item is announced as its name plus "tab" and its position ("Home, tab, 1 of 5"); the current one also says "selected".
2. Double-tap Animal. Focus stays on Animal, which now says "selected"; Home does not.

More expansion
3. Double-tap More. It says "expanded"; Inventory, Tasks, Feeding and Settings are reachable.
4. With it open, only the bar and the four items are reachable. The header and page behind it are skipped (`importantForAccessibility="no-hide-descendants"`, PR 139). Not yet confirmed on a device.
5. Only one tab says "selected" while it is open (PR 153; before it, More and the current tab both did).
6. Double-tap More again, an item, or press Back: it closes and the page is reachable again.

Repeat in Bangla and at 200% font (labels wrap, the bar is taller: nothing cut off, focus boxes match the items).

Known from a live accessibility dump (Pixel 8 emulator, TalkBack on, 2026-12-17): bar container labelled "Main menu"; each tab a clickable view named by its label, about 56dp tall; Home `selected`. Spoken output and the hiding in step 4 are the unchecked parts.

## Tasks tab (T2, unverified on device)

1. More, Tasks. The list shows open tasks, oldest due first. Tabs: All, Mine, Overdue (count), Blocked (count), Done.
2. Search by name or `TSK-001`; filter icon: date, category, priority (count badge). "Due today" pill sets today's range.
3. Tap a card: detail sheet (complete, snooze, cancel). Complete with the API stopped: it queues.
4. New task (needs `task.create`): name required, due day, optional cows and assignee (assignee only with `team.read`). Online only; offline shows a notice.
5. Repeat in Bangla, dark theme, 200% font, TalkBack. None of this was run on a device when the tab was written.

## Push notifications (T8 / WP12b), NOT yet run on a device

Expo Go cannot receive FCM push (and the app shows "Push does not work in Expo Go" in Notification settings), so this needs the **development client**.

Build (PRs never build; D4: EAS free tier only, local build when its limits are hit, never paid):
1. Firebase client file: download `google-services.json` for package `com.mdgalibhossain.rakhal` from the Firebase project `rakhal-cff95` (owner decision D8) and either put it at `apps/mobile/google-services.json` (gitignored, never commit it) or upload it to EAS as a **file** environment variable named `GOOGLE_SERVICES_JSON` (`app.config.ts` reads it). The service-account key is a different thing: it lives only in EAS as `GOOGLE_SERVICE_ACCOUNT_KEY` and in the API's `FIREBASE_CREDENTIALS_PATH`; agents never touch it.
2. (Only to test push against a local Metro and API. For the app itself, use the preview APK in section 2c.) `cd apps/mobile`, then `npx eas-cli@latest build --profile development --platform android` (cloud, free tier), or build on the machine with `pnpm.cmd exec expo run:android` (needs the Android SDK; `eas build --local` is documented by Expo for macOS and Linux only, so on this Windows machine use `expo run:android` or WSL).
3. Install the APK on the Pixel 8 emulator (needs a Google Play image: push does not exist without Google Play services), then `EXPO_PUBLIC_API_PORT=5005 pnpm.cmd exec expo start --dev-client --port 8081` and open the dev client.

Check, in this order:
1. Sign in as `worker@demo.rakhal.test` (Demo Farm). About 1.5 s later a sheet "Get alerts on this phone?" opens once. "Not now" closes it and never shows it again; Notification settings (bell, gear) has a "Push alerts" card with the reason and a "Turn on" button.
2. "Allow alerts" shows the Android 13+ permission dialog. Allow: the card says "On. This phone gets alerts even when the app is closed." and `GET /notifications/devices` (as that user) lists one `android` / `fcm` row. Deny twice: the card says it is blocked and offers "Open settings".
3. API stopped while turning on: the card says "No connection...", and "Try again" (or coming back to the app) registers once the API is up.
4. Send a push: the API needs `FIREBASE_CREDENTIALS_PATH` set; create a notification from the bell > New tab, or any server event for that user. App in the foreground: a banner and the unread badge updates. App in the background: the system shows it; tap it: a `/tasks` link opens Tasks, a `/animals/<id>` link opens that animal, anything else opens the inbox sheet. Kill the app (swipe away), send, tap: the same, from a cold start.
5. More > Settings > Sign out: the device row disappears (`GET /notifications/devices` empty); no push arrives after.
6. Repeat in Bangla and dark. A label or focus-order change needs a TalkBack pass (see "When to run TalkBack").

Not verifiable without a device: real FCM delivery, the permission dialog, the channel in Android settings (name "Rakhal alerts", importance high), cold-start tap routing. Jest covers the register/remove calls, token rotation, offline and denied states and tap routing with the native module mocked.

## Inventory single source of feed items (T-20261219-galib-03), checked on the device 2026-12-19

Pixel 8 AVD, Expo Go SDK 58, Metro on 8082 (8081 was taken), API built from the task worktree on 5006 (`pnpm build`, `PORT=5006 node dist/main`; an API started from another checkout may predate the feed-item routes and return 500). The farm the app was signed in to was an owner dev farm, not Demo Farm.

Verified: Create feed item sheet from Inventory (validation errors, pinned footer, zero-stock default, reference price); detail sheet shows reference price and nutrition; Edit nutrition sheet opens prefilled; feeding picker shows the Create button and the Out of stock badge on zero-stock rows; Create from the picker with an opening stock (50 kg, cost 15, date) selects the new item and shows "50 kg in stock".
Not covered on device: TalkBack, Bangla, dark theme, 200% font scale, iOS, offline state of the Create button (jest only). Test rows are named `ZZ-TEST-M-*`; delete them through the API afterwards.

## Feed Formulator (T-20261221-galib-01), checked on the device 2026-12-21 (read-only)

- Needs the NEW routes (`GET /feed/concentrations/page`, idempotent finalize): run the API from the branch (`node dist/main` after `pnpm build`, with `PORT` set), not a dev API started from another checkout. The dev API on 5005 was the main checkout's older code and answers `/feed/concentrations/page` as an id lookup (404).
- Seen on the Pixel 8 emulator (Expo Go, light, then dark at 200% font): More, Feed Formulator; Recipes list (row, Draft badge, kind chips, search); recipe detail (lines, totals, footer Delete + Finalize fixed); New recipe (mixer and TMR, average animal fields, Add feed picker with class chips, amounts, live Balance score and the fit grid with Close / Off target / Not measured badges); Needs (average animal 550 kg, 20 L: DM 17.85, CP 2.13, ME 155.65, calcium 40 g).
- NOT run on a device: Save, Finalize, Delete (the logged-in farm was a real one, so no write was pressed), Bangla, TalkBack, a worker login, scrolling past one page of recipes. Covered by jest only: `src/formulator/FormulatorScreen.test.tsx`.
- Expo Go's own floating tools button sits over the right end of the title row and search field; it is not part of the app.

## Feed Formulator, Feed plans segment (T-20261222-galib-11), checked on the device 2026-12-22 (partly)

- Run the API and Metro from the branch worktree on free ports (API `PORT=5006`, Metro `--port 8082` with `EXPO_PUBLIC_API_PORT=5006`); the Metro on 8081 may be another checkout. Plans use `GET/POST/PATCH/DELETE /feed/plans`, `POST /feed/plans/preview-fit` and `POST /feed/plans/:id/apply`, all already in `develop`.
- Seen on the Pixel 8 emulator (Expo Go, light, English, default font, demo owner, real seed data): More, Feed Formulator, chip "Feed plans"; list (status badge, summary, search, Active / With archived chips, New plan); detail (lines, recipe line marked, total, server fit grid for an average animal, Apply fixed above Edit and Archive); Edit sheet (name, notes, lines with kg, Add feed, Add recipe, total, fit reference chips, Cancel and Save pinned).
- NOT run on a device: Save (create or edit), Apply, Archive and its "in use" second confirmation (the farm holds real-looking data, so no write was pressed), Add feed and Add recipe pickers, the fit grid with measured nutrients (the E2E plans have unmeasured feeds), dark theme, Bangla, 200% font, TalkBack, a worker login. Covered by jest only: `src/formulator/PlansScreen.test.tsx` (labels en and bn, permissions, apply body and done view, apply conflict, archive 409 then removeAssignments, editor validation, paging) and `test/formulator-plans-model.test.ts`.
- Expo Go on the emulator logs a red "Cannot find native module ExpoApplication" box on first load (from `expo-notifications`, which Expo Go does not ship); dismiss it. It is not part of this change.

## Purchasing (T-20261221-galib-02), checked on the device 2026-12-21

Pixel 8 AVD, Expo Go SDK 58, Metro on 8082, API from the task worktree on 5015 (owner login, Demo Farm). Verified: More lists Purchasing (owner); the screen opens with KPI tiles, segment chips, search, filter button and "Record purchase"; the Record purchase sheet shows a fixed header, a scrolling body and the pinned footer (Cancel + Record purchase).
Not covered on device: Pay / Void / expense / supplier flows with real rows (jest covers them against real payload shapes), TalkBack, Bangla, dark theme, 200% font scale (jest only for the last two), iOS, offline state. Expo Go shows a red "Cannot find native module 'ExpoApplication'" screen once at start (expo-notifications in Expo Go); dismiss it, it is not Purchasing.
Test rows use the `ZZ-MOB-` prefix; deactivate suppliers with `PATCH /settings/suppliers/:id {"deleted_at": ...}` and void purchases/expenses through the API afterwards.

## Feed Formulator group target (T-20261221-galib-05)

- Check by hand: New recipe, TMR, "A group", pick a group; the "average of N animals" line and, for a mixed group, the warning text appear; Save posts `GROUP` + `animalGroupId`; the detail sheet shows "Made for the group". Delete the group in Animals and reopen the recipe: "This group was removed".
- Covered by jest only (`FormulatorScreen.test.tsx`, node `formulator-model.test.ts`); not run on a device. TalkBack not run (a new control and label were added: the group picker buttons and the group note).

## Finance (T-20261224-galib-06), PARTLY checked on a device (2026-12-24)

- Jest and node tests pass. A partial emulator run is recorded under "Results" below; it stopped when another session took over the emulator.
- Run the API and Metro from the branch worktree on free ports (used: API `PORT=5017`, Metro `--port 8087` with `EXPO_PUBLIC_API_PORT=5017`). Demo Farm only: opening the Wallet tab calls `GET /finance/accounts/farm-account`, which creates a wallet on a farm that has none.
- To check by hand, in English and Bangla, light and dark, font scale 1 and 2:
  1. More > Finance: balance / to collect / to pay tiles, period figures with their change line, last 5 transactions.
  2. Tap "To collect": Sales > Invoices opens with "With due" and All time. Tap "To pay": Purchasing opens the same way. Go back to Finance and tap again after changing the filter.
  3. Transactions: scroll past 20 rows, filter by type and period, open a row.
  4. Reports: profit and loss, cash flow (the demo farm has hundreds of accounts: check scrolling), both agings.
  5. Wallet: details, edit sheet, opening balance sheet (footer pinned above the keyboard).

Results, 2026-12-24 (Pixel 8 emulator, Expo Go, API 5005, Metro 8087, demo owner, Demo Farm, English, light, font 1.0; read-only):

- Pass: Overview tiles, period figures and recent list match `/finance/summary` and `/finance/transactions`; "To collect" opens Sales > Invoices with "With due" + All time (again after changing the filter); "To pay" opens Purchasing > Purchases filtered to "With due" + All time; transaction rows past row 50; type filter (Purchase); filter sheet footer pinned; detail sheet; Profit and loss; Cash flow (hundreds of accounts scroll); money-to-collect aging.
- Fail: the Purchasing tiles Total purchases / Paid / Still owed show 0. `GET /purchasing/summary` returns `{current, previous, changePct}` objects, `parseSummary` (`purchasing-model.ts`) reads them as numbers. Same code on `develop`; the Jest fixture uses plain numbers.
- Fail (backend, `common/finance/period.ts`): with a negative earlier figure the change sign is inverted (net profit from -4,000 to +1,25,78,14,665 shows "Down").
- Minor: no fog under the Finance sticky header (Purchasing has it); the detail sheet shows "No cash moved ৳0"; switching segments keeps the old scroll position; "To pay" (10,34,070) is larger than the purchases-only "Still owed" (5,98,810 from the API), the rest is presumably on the Expenses tab.
- NOT run: money-to-pay aging, Wallet (details, edit and opening balance sheets), period change on Overview/Reports, Bangla, dark theme, 200% font, TalkBack.
- The two failures and the three Finance minor points above (fog, "No cash moved" amount, scroll position) were fixed afterwards; NOT re-checked on a device.

## Healthcare page and sickness report (T4)

Demo Farm only; delete the cases you create.

1. More > Healthcare: the bottom bar stays; five figures match the web stat strip; the title, search and chips stick while the list scrolls.
2. Open a case: facts, actions (by permission) and history. Back closes the sheet.
3. Report sickness from the page, from an animal (Overview and Record event) and from Events: the same sheet, footer pinned with the keyboard open and at 200% font.
4. Stop the API, report for a cow, restart: the header pill shows one waiting, then exactly one case exists.
5. Pick a cow with an open case for the chosen condition: the warning shows and Report is disabled.
6. Bangla, dark theme, 200% font on the page and both sheets. TalkBack once (new labels: case card, filter button, animal row).
7. Report with a date two days back: the case and the animal timeline entry both carry that day and time.
8. After a report is sent, the animal timeline and Events history show it without a manual refresh.
9. Make a queued report fail (sell the cow before reconnecting): the sync sheet names the animal and condition. TalkBack on the date and time field.

## Case actions (T4-S2)

Demo Farm only, on a case you opened yourself. Recording a death removes the animal from the herd: use an animal you created.

1. Open a case: Log treatment and Health update need `healthcare.log-treatment`, Close case needs `healthcare.close-case`; a closed case offers none.
2. Log treatment with an inventory medicine: stock and unit show, the save button stays above the keyboard, the timeline gains the entry. Ask for more than is in stock: the server's reason shows and the form stays.
3. Log two medicines with a vet fee: two timeline entries, one fee.
4. Health update: temperature and progress are required; the case badge follows the progress.
5. Close as recovered: the case leaves the open list and a toast names the animal.
6. Record a death: the second confirmation appears and nothing is sent before it.
7. Stop the API and open an action: the offline notice shows and Save is disabled.
8. Bangla, dark theme, 200% font on the three sheets; TalkBack once (new buttons and chips).

## Health plans (T4-S4)

Seen on the Pixel 8 emulator (Expo Go), owner's dev account, no writes (Demo Farm is not in that account's list): More tile, list, detail, edit form, medicine picker and unit chips, discard confirm, apply preview, animal picker, stock shortfall blocking Apply, empty-form validation. List and new-plan form in dark theme at 200% font; list and apply sheet in Bangla.

NOT run on a device: Save (create or edit), Apply, Delete, type chips and search, a worker login, the keyboard over lower fields, TalkBack. Do those on Demo Farm:

Use prefixed test rows: applying a plan creates cases or rounds.

1. More > Health plans. The list, search and the type chips load; a worker without `healthcare.create` sees no "New plan".
2. New plan: pick a medicine for each step, check the unit chips, save with a missing dose first (nothing is sent).
3. Open the plan, Apply to animals: choose two animals and a date. The dated steps show; with little stock the shortfall shows and Apply is disabled.
4. Apply, then check the animals on the web (Healthcare > Protocols). Apply again: they are reported as skipped.
5. Edit and delete the plan.
6. Bangla, dark theme, 200% font, keyboard over the lower fields, TalkBack (new controls).

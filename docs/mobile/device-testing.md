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

## 2d. Continue with Google (ADR-011)
The button needs native code, so **Expo Go never shows it** (nor does a dev or preview APK built before the library was added). It is also hidden when `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is unset, and on iOS.

Owner setup, once, in the Google Cloud project that holds the web client:
1. Web OAuth client (ADR-011 setup). Its ID goes into the API's `GOOGLE_OAUTH_CLIENT_IDS` and into the app as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. The ID token the phone gets has this audience.
2. A second OAuth client of type **Android**: package `com.mdgalibhossain.rakhal` and the SHA-1 of the key that signs the APK (`npx eas-cli@latest credentials --platform android`, Keystore). A locally built debug APK is signed with another key and needs its own Android client. The Android client ID is not put anywhere in the app.
3. Give the app the web client ID. Dev client with Metro: `apps/mobile/.env` (see `.env.example`). EAS builds: a plain-text EAS environment variable, `npx eas-cli@latest env:create --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value <id> --visibility plaintext --environment preview --environment development` (add `production` when used).
4. Build a new APK (section 2c, or `--profile development`).

No Expo config plugin is needed for Android. Do not let `expo install` add one: without options it switches the app to the Firebase variant.

To check on the device (a Google Play image on an emulator): chooser appears; dismissing it says nothing; a new address lands on the "No farm yet" screen; sign out, tap again, the chooser appears again; with the API stopped, the no-connection message. A generic "Google sign-in did not work" straight after picking an account usually means the Android client's package or SHA-1 is wrong (`DEVELOPER_ERROR`).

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
- On Demo Farm (`owner@demo.rakhal.test`): create a plan, edit its length, apply to one animal with a far-future start date, delete the plan. Found: a deleted plan stays listed while animals are on it, now tagged Deleted and read only (seen on device).

NOT run on a device: re-apply skip message, type chips and search, a worker login, the keyboard over lower fields, TalkBack.

Use prefixed test rows: applying a plan creates cases or rounds.

1. Healthcare > Plans. The list, search and the type filter load; a worker without `healthcare.create` sees no "New plan".
2. New plan: pick a medicine for each step, check the unit chips, save with a missing dose first (nothing is sent).
3. Open the plan, Start course: choose two animals and a date. The dated steps show; with little stock the shortfall shows and Apply is disabled.
4. Start, then check the animals on the web (Healthcare > Protocols). Start again: they are reported as skipped.
5. Edit and delete the plan.
6. Bangla, dark theme, 200% font, keyboard over the lower fields, TalkBack (new controls).

## Subscription (T-20261227-galib-01), checked on the device 2026-12-27 (no writes)

- Pixel 8 emulator, Expo Go SDK 58, Metro from the worktree on 8083, demo owner on Demo Farm.
- Seen: More > Subscription; plan cards with neighbours peeking; Free card with excluded features; renew sheet (keyboard open on the coupon field); dark theme at 200% font (cards, price buttons, sheet); Bangla at 1x light. TalkBack on: `uiautomator dump` labels of the screen and the sheet.
- Not run: any submit (pay, coupon, downgrade, free activation), the waiting state after bKash, a trial or expired farm, a role without `subscription.manage`, spoken announcements, physical device, iOS.
- By hand: on a test farm, choose a plan, accept the terms, Pay with bKash (sandbox), return to the app, press Check payment; cancel in bKash and use Start again.

## Recipe edit, plan filter, archive warning (T-20261227-galib-09), checked on the device 2026-12-27

Pixel 8 AVD, Expo Go SDK 58, Metro 8086 and an API built from the branch on 5016, Demo Farm, own `ZZ Edit ...` rows (archived afterwards).

- English, light, 1x: More, Feed Formulator, open a draft TMR, Edit: name, target and amounts are filled in, the type is text and cannot change. Plus on one line, Save: the detail shows the new amount and totals. Archive on a recipe in a plan says "This recipe is in use" and names the plan; confirm removes it from the list. Feed plans, filter icon, "Active and archived", Apply: archived plans appear and the icon shows 1.
- Bangla, dark, 200% font: finalized mixer detail, edit form (with the keyboard open the amount field sits above it), archive sheet and filter sheet. Found and fixed: the type badge lost its second word, now plain text.
- TalkBack on (English, 1x): labels and roles of Edit, Archive, Finalize, the filter button and the filter sheet read from the dump; focus lands on "Filter plans. Heading".

NOT run on a device: TalkBack swipe order and TalkBack on the edit form, a recipe with a pinned lot or an archived feed (tests only), cow and group targets in edit, a worker login, the archive wording on animal groups, health plans and protocols, iOS.

## One place each and the guide (T-20261228-galib-06), checked on the device 2026-12-28

Pixel 8 emulator, Expo Go, API from this branch on a throwaway copy of the dev database.

- English, light, 1x: info button, the whole guide, All animals > Heifers: three heifers with 100 points hold places 1, 2 and 3; many with 72.8 are numbered on without a gap.
- Bangla, dark: board with ties at 1x, header and guide at 200% font.
- The info button is a new control: its label and the guide are in Jest (en light 1x, bn dark 2x). TalkBack was not run.
- Not checked on a device: the guide in Bangla at 1x, the tie line in the AQR and farm score sheets, iOS.
- Expo Go shares the sign-in between Metro ports, also with another `slug`. An API on a database copy renews the token there, and the app on the real database then asks to sign in again: use an account made for the test.

## Scoreboard stage and podium (T-20261228-galib-03), checked on the device 2026-12-28

Pixel 8 emulator, Expo Go, API from this branch on a throwaway copy of the dev database (extra cows and renamed rival farms).

- English, light, 1x: own cows, heifers, calves, All animals, Farms, badge sheet, AQR sheet from the pinned own place.
- Bangla, dark, 1x: All animals, Farms, badge sheet, filter sheet. Bangla, dark, 200% font: rows instead of the podium.
- Ties (three first places) gave three gold medals; replaced the same day by one place each (ADR-009 "Equal scores"). A long name lengthens its banner only.
- Screen-reader labels, roles and selected state read from the `uiautomator` dump. The podium reads second, first, third (left to right); each label starts with its place.
- Not checked: TalkBack speech, iOS, a small phone, reduced motion and the past-month title on a device (Jest covers the title).

### Rakhal IDs and profiles (same task)

- English, light, 1x: IDs on podium and rows (four farms named "Jamuna Dairy"), animal profile, her farm with Back, own farm score sheet with ID, join text, joining.
- Bangla, dark: farm profile at 1x and 200% font, farm rows at 200%. IDs keep Latin digits.
- Not checked on a device: a farm that left (Jest covers it), TalkBack speech, iOS.
- After a Metro restart Expo Go can close while the first bundle builds: start the app a second time.

## AQR explanation and Scoreboard (T-20261227-galib-11), checked on the device 2026-12-27

Pixel 8 AVD, Expo Go SDK 58, Metro 8083 and an API built from the branch on 5017, demo owner on Demo Farm, three own demo cows (deleted afterwards).

- English, light, 1x: More > Scoreboard, own cows, a row opens the AQR sheet, farm score sheet, Farms view, join with a district (search with the keyboard open), district filter, All animals, leave. AQR on an animal card and on the animal page opens the same sheet.
- Bangla, dark, 200% font: Scoreboard and AQR sheet. Bangla, dark, 1x: Scoreboard, both sheets, animal page.
- TalkBack on (English, 1x): labels and roles of the Scoreboard screen read from the `uiautomator` dump.

NOT run on a device: TalkBack swipe order and TalkBack on the sheets, a Free plan farm, a worker login, a past month, rankings with other farms in them, heifers and calves, offline, a physical device, iOS.

## Animal photo (T-20261228-galib-08)
Run 2026-12-28 on the Pixel 8 emulator (Expo Go): add with a gallery photo, thumbnails, change (36 MP image), remove, camera permission denied. NOT run: camera capture, offline, Bangla, dark theme, font scale 2, TalkBack. Checklist:
- Add Animal: photo from the camera and from the gallery; save; the photo shows in the list and on the animal.
- Animal screen: tap the avatar, change, then remove. Deny the camera permission once and read the message.
- Stop the API, try a change (message), and reopen the list: a photo seen before still shows from the image cache.
- TalkBack on the avatar button and the chooser; both themes; Bangla at font scale 2.
- A large camera photo uploads (server limit 8 MB, `MEDIA_MAX_UPLOAD_BYTES`).
- The permission strings in `app.json` need a new native build; Expo Go shows its own.

## Animal badges (T-20261228-galib-10), NOT yet run on a device
Needs an animal with earned badges (`RatingBadge` rows), ideally one with a parent that also has one.
1. List card: rosettes under the tag line are readable at 20dp; the card does not grow awkwardly in Bangla or at 200% font.
2. Animal page: the Badges row opens the sheet. Earned badges show date and switch, the rest a lock. Turn one off: it leaves the card, the page and the tree; turn it on: it returns.
3. Offline: cached list still shows badges; the sheet shows one load error with Retry. An account without `cattle.update` sees no switch.
4. Family tree: rosettes sit on the card's top edge, left of the connector line, at every zoom level; cards still open on tap.
5. Light and dark theme, and TalkBack (new labels on the card, the Badges row, the switches and the tree).

## Monthly reports (RPTM2), checked on the device 2026-12-29

Sign in as the demo owner, choose Demo Farm, More, Reports. Checked: en and bn, light and dark, 200% font, month sheet, PDF share sheet.
"Update report" rebuilds from the current data, so on the shared dev database the figures can change a lot.

Not yet run on a device: first-time Prepare, failed / plan-blocked / no-permission / offline states, per-animal lists, chart tap, the `reports/` cache folder and its sign-out clear, a Bangla farm name in the shared file, the pull-to-refresh spinner, TalkBack.

## Farm profile (T-20261229-galib-14), checked on the device 2026-12-29

Pixel 8 emulator, Expo Go, API and Metro from the branch (5105, 8083), owner account.

- Seen: More > Farm profile, the screen (dark and light), edit sheet with the keyboard open on Upazila, gallery pick with 3:1 crop, cover upload and remove, font scale 2, Bangla.
- Fixed from this run: the score and badge rows painted over the card's rounded border.
- Not run: camera capture, the farm (logo) picture, saving the edit sheet, manager and worker accounts, offline, TalkBack.
- Seen once: an "Uncaught Error: Cannot find native module 'ExpoApplication'" log box from `expo-notifications` on the first open; it did not return after a force-stop.

1. Open a case: Log treatment and Health update need `healthcare.log-treatment`, Close case needs `healthcare.close-case`; a closed case offers none.
2. Log treatment with an inventory medicine: stock and unit show, the save button stays above the keyboard, the timeline gains the entry. Ask for more than is in stock: the server's reason shows and the form stays.
3. Log two medicines with a vet fee: two timeline entries, one fee.
4. Health update: temperature and progress are required; the case badge follows the progress.
5. Close as recovered: the case leaves the open list and a toast names the animal.
6. Record a death: the second confirmation appears and nothing is sent before it.
7. Stop the API and open an action: the offline notice shows and Save is disabled.
8. Bangla, dark theme, 200% font on the three sheets; TalkBack once (new buttons and chips).

## Healthcare: three tabs (T-20261231-galib-03)

Healthcare. Use a demo farm, test animals and a plan you made yourself. NOT yet run on a device.

1. Sick animals is the first tab; badges show open cases and medicine work late plus today. No figure tiles or title.
2. Filter: status and priority in one sheet, applied by Apply. The Healthy card opens "Herd health". + reports a sickness.
3. With a held animal the "Do not sell milk/meat" line shows and opens the list; with none there is no line.
4. A card shows a priority badge only for High or Critical; day of illness and plan progress are in the case detail.
5. Medicine work: Late, Today, Later. Finished is under the filter. A step added by hand (no course) is listed and opens the step sheet.
6. Open a course: due days with their animals and "Record all (N)", other days closed; open and close one.
7. Record all asks first. With too little stock for some animals the sheet shows recorded, still due and why.
8. Cancel course asks first and warns about stock. Only cancel a course you started.
9. Plans: search, kind filter, New, open a plan, Start course, edit, archive. More has no "Health plans"; `/health-plans` lands on this tab.
10. Offline: one error with one retry per tab; Record all, Save and Cancel course are disabled in an open course.
11. Bangla, dark theme and 200% font: the three tabs scroll sideways and the last one is reachable.

### Before the redesign: protocol rounds (T4-S3)

Checked on the Pixel 8 emulator 2026-12-30 (Demo Farm, API built from the branch), on a test plan with no medicine: lists, round grid, Skip with a reason (keyboard under the field), Record all due, Move with the date picker, Cancel round; dark at 200% font and Bangla (read only). Card labels read from `uiautomator dump`.
NOT run on a device: recording a dose that draws stock, a single Record from the step sheet, the Finished tab, offline, a worker login, the next page of a large round, TalkBack with swipes, iOS.

## Healthcare: overview cards (T-20270101-galib-03)

Healthcare. Demo farm. Check both languages, dark theme and 200% font.

1. Four cards sit above the search row: Healthy, Sick now, Vaccine / deworm due, Do not sell. At 200% font the list under them must still be usable.
2. Healthy opens Herd health (month figures first). Sick now opens Sick animals, due opens Medicine work, Do not sell opens the held animals.
3. Report sickness has no "Care type".
4. Open a case: Log treatment, Health update and Close case stay pinned at the bottom while the history scrolls.

# ADR-009: AQR is computed from records, not accumulated from events

Date: 2026-12-27. Status: accepted by the owner (chat, 2026-12-27). Replaces the points table in PRD §19.2 and AQR-01..08.

## Context

AQR was a running total: +50 at registration, +0.5 per logged milk session, −10 per sickness, +3 per medicine dose, and so
on, clamped to 0..100. The audit found:

- Litres were ignored. A 2 L cow and a 25 L cow earned the same.
- Nothing faded. From 50, two logged sessions a day reach 100 in 50 days, where every cow ties.
- A sickness could raise the score: −10, four doses at +3 each, +5 for recovery = +7.
- Reporting a sickness cost points, so hiding it paid.
- Two events at once could lose points (read, add, write without a lock); undoing an old event restored an old total and
  erased what came after; a later event could give a dead animal a score again.
- Every cow's milk session wrote a hash-chained Activity Log row, under a farm-wide lock.

## Decision

`src/modules/rating` recomputes the score from the farm's records. Same records, same score: it can run at any time, any
number of times. It is the only writer of `Cattle.aqrScore`. All numbers are in `domain/aqr-rules.ts`.

| Animal | Parts (100 points) |
|---|---|
| Cow, in milk or dry | milk 55 (45 litres against what is expected for days since calving and lactation number, 10 steadiness), health 25, breeding 20 |
| Heifer | growth 40, health 35, breeding 25 |
| Calf | growth 45, health 35, colostrum 20 |
| Bull, steer | not rated yet: a fair score needs many recorded services |

- **Milk:** last 30 days without today; expected litres earn 30 of 45, 1.5 times as much earns all. A dry cow keeps the
  points of her last lactation, so going dry never costs anything. Milk withheld after medicine counts.
- **Sickness:** 3 / 6 / 12 / 20 points for low / medium / high / critical, full while the case is open, fading to zero
  30 / 30 / 60 / 90 days after recovery, 1.5 times when the same disease returns within 90 days. Reporters pick the
  severity and get it wrong, so mastitis, lameness, metritis and ketosis count as at least medium and milk fever as high.
  Doses never earn points.
- **Too few records means no score** (`null`, shown as a dash with the reason), never 0.
- **Every point is explained.** `GET /cattle/:id/aqr` returns the lines (code, points, parameters) and the rule book; the
  app translates the codes. The lines always add up to the score, because both come from the same calculation.

**Farm score:** litres per milking cow 40, health 25, breeding 20, record keeping 15, inside herd-size brackets (1-10,
11-50, 51-200, 201+). Litres are divided by all milking cows, and a day counts only when it was logged within 3 days, so
leaving out weak cows or back-filling does not help. Fewer than 20 logged days of 30: not ranked.

**Refresh:** nightly inside the existing 05:00 run, for farms that logged milk in the last 35 days or joined the board; one
animal at once after a health or breeding record, and when her score is opened; the whole farm on the first scoreboard
visit of the day. No new job, no new infrastructure.

**What is permanent:** nothing in the score. `AnimalRatingMonth` and `FarmRatingMonth` hold one row per subject per calendar
month (a season, Asia/Dhaka). The running month's row is rewritten at every refresh; when the month ends it stops changing,
so past winners, rank changes and "vs last month" need no snapshot job. Badges (`RatingBadge`) are earned once and kept.

**Who sees what:** the score and its explanation: everyone who can see the animal. Own-farm ranking, badges and streak:
every plan. Comparing with other farms: Pro, after the owner's consent and with a district set. Other farms see farm name,
district, animal name and score; never internal ids, tags, litres or money (Rakhal IDs and profiles: see the note below).

## Consequences

- Old scores are cleared by the migration: they are on another scale. How they came about stays in the Activity Log.
- `ActivityLog.aqrImpact` and `previousAqrScore` stay for old rows (they are part of the hash) and are no longer written.
- The Admin "AQR configuration" stub (`AqrConfigService`) is gone. Tuning is one file; rebuild a config on top of it when
  the admin panel really needs it.
- **To confirm before launch:** `EXPECTED_MILK_CURVE` (18 L at day 60 to 90 for a grown crossbred) and
  `EXPECTED_WEIGHT_CURVE` are starting estimates, not taken from a published standard. A dairy vet should check them.
- One list for all breeds: local breeds rank below Friesian crosses. Per-breed lists need clean breed names first (farms
  type them freely).

## Rakhal IDs and profiles (2026-12-28, T-20261228-galib-03)

Farms and animals share names ("Jamuna Dairy"), so each gets a short permanent **Rakhal ID**: `F-7K4M2`, `A-7K4M2X`
(`Farm.publicId`, `Cattle.publicId`). Owner decision: random, so it shows neither how many farms Rakhal has nor how big a
herd is; no 0/O, 1/I and no vowels. The database makes it (column default `rakhal_public_id`), so every way of creating a
row gets one. It is a label, not a key: a lookup by it always checks what the viewer may see. `Farm.farmCode` stays for the
admin panel.

`GET /scoreboard/farms/:publicId` and `/scoreboard/animals/:publicId` (same guards and plan as the leaderboard) show, by
owner decision, only: ID, name, district, animal type, score, place, the last 6 months of those, which badges, and a farm's
five best animals. Not shown: breed, age, litres, herd size, tags, badge dates and counts (they would reveal calvings). A badge the farm hides on an animal is left out of that animal's public profile, and of the farm's unless another animal shows it (2026-12-29).
Not joined, left, deleted and unknown all answer the same 404. The join text names IDs, past months and badges.

**Before release:** farms that joined under the older text did not agree to IDs, past months and badges. Confirm that none
is on the board in production, or ask them to accept again. The migration fills existing rows one by one inside a table
lock (12,000 animals took seconds locally): run it at a quiet hour.

## Equal scores (2026-12-28, T-20261228-galib-06)

Points have ceilings and steps, so equal scores are common (129 of 134 heifers in the dev data). Owner decision: a place
holds one animal or farm. The score itself does not change; equal scores are ordered by, one after the other:

1. Merit without the ceiling: litres against what is usual (cows), weight against what is usual (heifers, calves), litres
   per milking cow (farms).
2. Records: days of milk logged (at most the 30-day window), the more recent weighing, or days logged on time (farms).
3. The month's draw: `md5(month:id)`. Fixed all month, different the next month, so it does not favour the same one.

`AnimalRatingMonth.tieMerit` and `tieRecords` hold 1 and 2; farms already had both. The order is written once, in
`place-order.ts`, and used by the lists, profiles, past months and the Top 3 badge: use it with `ROW_NUMBER()`, never
`RANK()`. Tie values are not part of any response. Months finished before the migration have none and go to the draw. The
migration makes every farm rate again on its next visit.

Scores of a finished month are final; places in it are counted among the farms on the board today, so a farm joining or
leaving still moves them. The Scoreboard guide (info button) says this in plain words; its numbers are tested against
`aqr-rules.ts`.

# Farm Profile: analysis (app and web)

Date: 2026-12-29. Status: **Proposed**. Nothing is built. Claim T-20261229-galib-14.
Sources: code on `develop`, ADR-009, and three reviews (requirements, architecture, screen design). Nothing was run or viewed on screen.

## 1. Summary

A Farm Profile needs no new service, table or infrastructure. Much of it already exists but is scattered. Recommended order: the farm's own profile first, sharing with other farms second, a public web link not now.

## 2. What exists today

| Need | Today | Gap |
|---|---|---|
| Name, description, division, district, upazila | `Farm` model, `PATCH /settings/farm`, web settings form | No edit screen in the app. Location is free text |
| Address, phone | `Farm` model, collected through billing | Not in the farm settings form or its update DTO |
| Profile picture | `Farm.logo` column, report PDFs read it; `FARM_LOGO` media type | Nothing writes it |
| Cover picture | Nothing | Column and upload |
| Map pin | Nothing | See decision F4 |
| Score, ranking, badges, streak | Scoreboard (ADR-009) | Not shown together with the farm's identity |
| How other farms see a farm | `GET /scoreboard/farms/:publicId`, app `ProfileSheet` | No pictures |
| Web Scoreboard | Empty stub page | Whole feature |

## 3. Scope

**First version:** cover, logo, name, Rakhal ID (such as `F-7K4M2`), description, location, score, place in herd-size group, badges, streak. Edit on app and web. Logo on report PDFs.

**Later:** pictures on the Scoreboard view for other farms, share as image, photo gallery, rank history, web Scoreboard, public link.

**Not planned:** social feed, followers, likes, reviews, marketplace, hand-typed awards (they cannot be checked), custom app colours, a new score formula.

## 4. Screens

App entry: a "Farm profile" row under More, and the farm's own Scoreboard row. No in-page title.

```
[<]                          [edit]
+----------- cover 3:1 -----------+
+---------------------------------+
  (logo)  [camera]
  Farm name
  F-7K4M2 · Upazila, District
  Description
  [ Score 78/100 · Place 4 of 52 (i) ]
  [ Badges ]
  [ Last months ]
  [ Best animals ]
  [ Preview as other farms ]
```

Web entry: the farm switcher and Settings. New `/farm-profile` page.

```
+------------- cover 3:1 --------------+
+--------------------------------------+
(logo)  Name · F-7K4M2 · District  [Edit]
[ Score / Place ]   [ About / Location ]
[ Badges ]          [ Last 6 months ]
[ Best animals ]
```

Use one cover ratio (3:1) on both, so one crop works everywhere.

- **No score:** show "—" and why (too few logged days, not joined, plan). Never 0.
- **No picture:** tinted block with the farm's initial; the owner sees "Add cover".
- **Failures:** one error with one retry per screen; a failed upload keeps the old picture.
- **Offline:** show what was last loaded; editing is disabled.
- **Reuse (app):** `PhotoSourceSheet` and `animal-photo.ts` (needs an aspect and title option), `BadgeArt`, `FarmScoreSheet`, `BoardGuideSheet`, `JoinSheet`.
- **Reuse (web):** the staged photo upload from the cattle form, `updateFarmSchema` and `useUpdateFarm`. There is no cropper; start with a centre crop and preview. Badge art and score widgets are new work on web.

## 5. Data and API

One additive migration on `Farm`: `logoAssetId`, `coverAssetId`, `profilePublishedAt`, `profileConsentVersion`, `profileBlockedAt` (admin takedown). Add `FARM_COVER` to `MediaUsage`. Leave the unused `logo` column and drop it later.

| Endpoint | Who | Change |
|---|---|---|
| `GET /settings/farm` | `settings.read` | Add logo, cover, visibility |
| `PATCH /settings/farm` | `settings.update` | Check district against the 64 names |
| `POST` / `DELETE /settings/farm/logo`, `/cover` | `settings.update` | New; same pipeline as the animal photo, upload throttled |
| `PUT /settings/farm/profile-visibility` | `scoreboard.join` (owner) | New; records consent |
| `GET /scoreboard/farms/:publicId` | as today (Pro) | Add logo and cover when published and not blocked |

The app composes the own-farm screen from `settings/farm`, `scoreboard/summary` and `scoreboard/badges`.

### Things to get right

1. **Internal farm id would leak.** Picture keys are `farms/{farmId}/...`, so a signed URL shows the id that ADR-009 hides. Use `profile/{assetId}/...` for logo and cover, and update `logo-guard.ts` and `report-compute.service.ts`, which accept only the old prefix.
2. **Transparent logos.** Uploads are saved as JPEG, so a transparent PNG would likely turn black. Flatten onto white.
3. **Workers cannot read farm settings** (no `settings.read`). If they should see the profile, they need a small read route for name, pictures and location.
4. **Lapsed subscription:** removing pictures and unpublishing must still work.
5. **Abuse:** offensive or stolen pictures, a copy of a known farm, phone numbers or ads in images, workers' or children's faces. Do not show pictures to other farms before there is a report action and an admin takedown.
6. **Theft risk:** keep location coarse. Photo location data is already stripped on upload.

## 6. Work packages

| # | Size | Work |
|---|---|---|
| 1 | M | Backend: migration, upload and delete, key prefix, report logo, district check, e2e |
| 2 | M | App: own farm profile and edit |
| 3 | M | Web: own farm profile and edit |
| 4 | M | Publish opt-in, pictures for other farms, report and takedown, ADR-009 note (security review first) |
| 5 | M/L | Web Scoreboard with farm profiles |
| 6 | M | Public page, only if approved |

One claim and one PR each. 2 and 3 can run in parallel after 1; they share only message files and the API client.

Until package 5, a web-only owner can see a score but cannot join the Scoreboard on web.

## 7. Decisions for the owner

| # | Question | Example | Recommendation |
|---|---|---|---|
| F1 | Who can see the profile? | Can a buyer without Rakhal open a link? | Farm members first, then Scoreboard farms. No public link yet: anyone could collect the data, and a picture cannot be recalled once copied |
| F2 | What do other farms see? | Does "Jamuna Dairy" show its cover to a competitor? | Logo and cover only, as a separate opt-in that is off by default. Never phone or address. Description later, as free text can carry phone numbers and ads |
| F3 | Who edits pictures and details? | May the manager change the cover? | Owner only, as for farm details today (the server already refuses a manager). Built this way |
| F4 | How exact is location? | "Shahjadpur, Sirajganj" or a map pin? | Division, district, upazila names. A pin costs map setup and shows thieves where the cattle are |
| F5 | Free or paid? | Can a Free farm add a logo? | Profile and pictures on every plan; comparing stays Pro |
| F6 | What is "branding"? | Only logo and cover, or also your own colour? | Logo, cover and description |

F2 changes what you approved in ADR-009, so farms already on the Scoreboard would need to agree again before their pictures appear.

Target number of farms was not asked. The first version needs nothing expensive.

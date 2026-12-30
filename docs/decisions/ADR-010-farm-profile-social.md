# ADR-010: Farm profiles that other farms can see and follow

Date: 2026-12-30. Status: backend built, **off** (`FARM_PROFILE_SOCIAL_ENABLED=false`) until launch after the MVP.
Owner asked for it in chat on 2026-12-30: farm owners share animal performance, daily milk, KPIs, achievements and ranks,
and people follow farm profiles. The points marked *default* were chosen by the agent and are the owner's to change.

## Decision

- `FarmProfile` (one per farm): published, when and by whom the terms were accepted, admin takedown (`blockedAt`), and
  five share switches. No row or not published = 404 for everyone else.
- `FarmFollow`: a **person** follows a farm (*default*), no approval needed (*default*). The farm can block a follower;
  the row stays, so unfollow-and-follow-again does not undo a block.
- Every switch is off until the owner turns it on; only the owner can change them (`scoreboard.join`) (*default*).
- Free on every plan (*default*).
- Module `src/modules/farm-profile`, routes `/farm-profiles/*`; every route answers 404 while the flag is off.

## Change to ADR-009

ADR-009 says other farms never see litres or herd size. That still holds for the Scoreboard. A published profile is a
separate opt-in: `share_milk` shows daily litres and milking cows, `share_kpis` herd size and litres per cow. Rank is
shown only if the farm also joined the Scoreboard. Money, tags, breeds and internal ids are never shown. Farm and animal
names and the farm description are free text written by the farm.

Farm logo and cover are now stored under `profile/<assetId>/`, so a signed URL does not carry the farm id. Pictures
uploaded before this are not shown to others until uploaded again.

## Before the flag is turned on

- A way to report a profile, and an admin screen for `blockedAt` (today: set in the database).
- The text the owner accepts (`SHARING_CONSENT_VERSION`), naming each shared part: name, description, location, logo, cover, herd
  size, litres per cow (together they give total litres even with daily milk off), logged days and streak.
- Rate limits on viewing and following, and a look at whether Rakhal IDs can be guessed in bulk.
- Screens on web and app; typed response DTOs in OpenAPI.
- Account deletion must remove follows (the database cascades when a `User` row is deleted, not on soft delete).

## Later, without reworking this

Posts and a feed, likes, comments, sharing single animals, public web page.

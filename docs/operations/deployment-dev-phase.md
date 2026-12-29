# Deployment routine, development phase

Applies while Rakhal has **no real users** (the server holds test farms only). It is the repeatable path from
"merged" to "live" on the single VPS. Production-grade setup, backups, restore drills and disaster recovery stay in
[deployment.md](deployment.md); this file is the day-to-day routine and the rules that keep it safe. Decision and
rationale: [ADR-008](../decisions/ADR-008-single-vps-docker-deployment.md).

When a step here turns out wrong or changes, fix this file in the same PR. Add a row to the release log (section 7)
after every deploy.

```
feature PR  ->  develop  ->  PR develop -> main  ->  CI builds images (GHCR, tag sha-<7>)
            ->  on the VPS: preview changes  ->  scripts/deploy.sh  ->  one-off data steps  ->  smoke check
```

Deploying is manual and deliberate. Merging to `main` only publishes images; it never touches the server.

## 0. One-time on the VPS: the `dc` helper

`dc` is not installed; it is a tiny script. Aliases do not survive a new login, so use a script on the PATH:

```bash
su - rakhal                       # user `rakhal`, repo in ~/rakhal
mkdir -p ~/bin
printf '#!/bin/sh\nexec docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml "$@"\n' > ~/bin/dc
chmod +x ~/bin/dc
```

Every session: `cd ~/rakhal && export PATH="$HOME/bin:$PATH"`. `dc` reads `.env.prod` and the compose files from the
current folder, so run it from `~/rakhal`.

## 1. Release flow, step by step

1. **Features merge into `develop`** through PRs, as usual. Nothing deploys.
2. **Decide to release.** Batch as many PRs as you like per deploy.
3. **Open a PR `develop` into `main`.** Its CI builds all five images and runs the compose smoke test (boots the full
   stack and runs every migration on an **empty** database). Merge it with a **merge commit**, not squash, so the two
   branches stay related.
4. **Wait for the `Images` workflow on the `main` commit to go green** (GitHub, Actions, Images). Note the full commit
   sha. The image tag is `sha-` plus its first 7 characters.
5. **Preview what the deploy changes** (on the VPS):
   ```bash
   cd ~/rakhal && export PATH="$HOME/bin:$PATH"
   git fetch origin
   live=$(sed 's/^sha-//' .deploy/current)
   git diff --name-only $live origin/main -- apps/api/prisma/migrations .env.api.example .env.prod.example \
     docker docker-compose.yml docker-compose.prod.yml scripts/deploy.sh
   ```
   - A **migration file**: read it. `DROP`, `RENAME`, or a type change means section 2 applies.
   - An **`.env.*.example` file**: compare with the real `.env.api` / `.env.prod` and add new keys first. A missing
     key makes the API refuse to start (`Invalid environment variables`).
   - A **compose, Docker or script file**: the deploy itself changes. Read the diff.
6. **Deploy:**
   ```bash
   git checkout <full-commit-sha>
   scripts/deploy.sh sha-<7 chars>
   ```
   The script validates, pulls the images, takes a backup, runs migrations, swaps the containers and waits for
   api, web and admin to be healthy (it rolls back automatically if they are not). Read the last lines: you want
   `OK: sha-<7> is live (was sha-<old>)`.
   - While the R2 backup is not working (see section 8), add `SKIP_BACKUP=1` **and take a local dump first** (section 2).
7. **One-off data steps** the release needs (the PR description says so; most releases have none). Always pin the
   version:
   ```bash
   IMAGE_TAG=sha-<7 chars> dc run --rm --no-deps migrate pnpm exec ts-node -r tsconfig-paths/register prisma/<script>.ts
   ```
   The `migrate` service is the `api-migrator` image: it has the full source and dev dependencies, so any script under
   `apps/api/prisma/` runs there. Scripts must be idempotent.
8. **Smoke check:**
   ```bash
   curl -fsS https://api.rakhal.app/health && curl -fsS https://api.rakhal.app/ready
   dc ps
   ```
   Then open `https://farm.rakhal.app/` in a browser, log in and click through what changed.

## 2. Database changes

- **`deploy.sh` runs `prisma migrate deploy` before it swaps the app.** Pending migrations apply to the real database
  automatically. Never run migrations by hand. If a migration fails, the old app keeps running untouched.
- **Writing a migration:** add a new file, never edit an applied one. Hand-write the SQL when Prisma wants to reset the
  database (see `AGENTS.md`). Test it locally against realistic data, not only an empty database: the CI smoke test
  only proves it works on an empty one.
- **Additive is safe:** a new table, a nullable column, an index, a new enum value. The old and the new app both work,
  so rollback stays possible. (An enum value added in a migration cannot be used in the same transaction: compare as
  text in a CHECK, as `20261221150000_feed_concentration_group_target` does.)
- **Destructive is dangerous:** dropping or renaming a table or column breaks the old app, so `rollback.sh` is useless.
  Do it in two releases: (1) add the new thing, write to both, stop reading the old one; (2) drop the old thing once
  release 1 is proven.
- **If a destructive change really must ship in one step, take a dump first**, to the server disk (needs no R2 or age):
  ```bash
  dc exec -T postgres pg_dump -U rakhal -d rakhal -Fc > ~/pre-release-$(date +%F).dump
  chmod 600 ~/pre-release-*.dump
  dc exec -T postgres pg_restore --list < ~/pre-release-$(date +%F).dump | head -5   # must print entries, no error
  ```
  The dump is unencrypted and holds all data: keep it private, copy it off the server if you can, delete it when the
  release is proven.
- **Data for existing rows:** put it in the migration SQL if it is cheap. If it needs application code, write an
  idempotent script (safe to run twice), name it in the PR description, and run it in step 7. Example:
  `prisma/backfill-starter-feed-items.ts` (starter feed catalogue for existing farms).

## 3. Rules

- **Always deploy a pinned `sha-...` tag.** Never `latest`, never a bare `dc up` for the app. A `dc` command without
  `IMAGE_TAG` falls back to `latest`, which is whatever image happens to be on the server (see LESSONS 2026-12-21).
- **Never `pnpm seed` on the server** (it creates demo accounts with passwords published in the repo) and **never
  `down -v` / `docker volume rm`** (that deletes the database).
- **Mobile builds ship after the API is live.** API changes are kept additive so existing builds keep working.
- **Web and admin deploy together with the API** (one `deploy.sh` run swaps all of them).

## 4. Rollback and recovery

- Safe case (no destructive migration in the release): `scripts/rollback.sh` (previous version from
  `.deploy/history`) or `scripts/rollback.sh sha-<7>`. It skips backup and migrations.
- If the release contained a destructive migration, `rollback.sh` and the automatic rollback start an old app that
  needs tables or columns that no longer exist. Recovery is a **restore from a dump** or a **forward fix**:
  ```bash
  dc stop api web admin
  dc exec -T postgres pg_restore -U rakhal -d rakhal --clean --if-exists --no-owner < ~/pre-release-<date>.dump
  ```
  then redeploy the previous version from `.deploy/history`. This replaces live data with the dump: do not run it
  casually.

## 5. Troubleshooting seen on this server

| Symptom | Cause and fix |
|---|---|
| `dc: command not found` | Section 0. Run from `~/rakhal` as user `rakhal`. |
| `Cannot find module './<script>.ts'` when running a script | `IMAGE_TAG` was not set, so the old `latest` migrator image ran. Prefix the command with `IMAGE_TAG=sha-<7>`. |
| `backup list` prints `== daily ==` and nothing under it | No backups in the bucket. Section 8. |
| `curl https://farm.rakhal.app/` returns 307 | A redirect (the root sends visitors on). Check with `curl -sI` and `curl -L`; the final page must be 200. |
| Compose warns that volume `rakhal-redis-data` does not match | Harmless: an old unused volume with a different compose label. |
| Login banner `System restart required` | OS updates pending. Reboot when the site is not being changed. |

## 6. Verified facts about this setup (2026-12-21)

- Server user `rakhal`, repo in `~/rakhal`. Services: caddy, postgres 16, redis 7, api, web, admin, backup, plus the
  one-shot `migrate`.
- Registry: GHCR (`ghcr.io/md-galib-hossain/rakhal-*`), pulls work from the server.
- Images are built and pushed only on a push to `main` (`.github/workflows/images.yml`). A PR into `main` builds
  without pushing and runs the compose smoke test.
- `.env.api` and `.env.prod` live on the server only (mode 600).

## 7. Release log (add a row after every deploy)

| Date | Tag (from, to) | Migrations | Notes |
|---|---|---|---|
| 2026-12-21 | `sha-c63f927` to `sha-d93e6e8` | `20261219120000_inventory_feed_single_source` (destructive: drops `FeedIngredient`, `FeedIngredientOverride`), `20261221150000_feed_concentration_group_target` (additive) | First deploy of this routine. `SKIP_BACKUP=1` because the R2 backup was not working; local dump `~/pre-release.dump` (1.3 MB) taken first. Backfill `backfill-starter-feed-items.ts` created 95 items across 8 farms. `/health` and `/ready` ok. |
| 2026-12-28 | `sha-d6b0e9f` to `sha-ac0df0e` | `20261227120000_aqr_computed_rating` (clears every `Cattle.aqrScore`), `20261228120000_rakhal_public_ids` (additive), `20261228130000_rating_tie_break` (additive) | `SKIP_BACKUP=1` after the pre-deploy backup failed (section 8); local dump `~/pre-release-2026-12-28.dump` (1.6 MB) taken first. No data scripts. api, web and admin healthy; `/health`, `/ready` and the farm login page answered 200. `https://admin.rakhal.app` did not resolve from the laptop used to check. Releases between 2026-12-21 and this one were not logged. |

## 8. Open items

- **R2 backup is not working.** Cause found 2026-12-28: `.env.prod` on the server still holds placeholder values
  (`AGE_PUBLIC_KEY` starts `age1placeholder`, the R2 endpoint is `placeholder.r2.cloudflarestorage.com`), so there are
  no nightly backups. Set the real `AGE_PUBLIC_KEY` and `R2_*` values ([deployment.md](deployment.md) sections 1.1 and 1.3),
  then run `dc run --rm --no-deps backup backup-now`. Until it succeeds, deploys use `SKIP_BACKUP=1` after a local dump.
  Required before real users.
- Server reboot pending for OS updates.
- `https://farm.rakhal.app/` answered 307 on 2026-12-21; the redirect target and final status were not recorded.

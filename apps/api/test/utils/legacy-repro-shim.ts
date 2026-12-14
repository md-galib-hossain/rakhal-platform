import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { json } from 'express';
import { PrismaService } from '../../src/core/database/prisma/prisma.service';

/**
 * RAKHAL-490: the old `POST /reproduction/{heat,breeding,calving,abortion}-events`,
 * `pregnancy-diagnoses` and `cattle/:id/dry-off` routes are gone. This test-only
 * shim rewrites those calls onto `POST /cattle/:id/events` and unwraps the
 * response to the bare detail row the old routes returned, so the lifecycle
 * specs keep exercising the same services through the one real write path.
 * Provenance is pinned to RECORDED so old-dated fixtures keep their costing.
 *
 * T-20261209-galib-01: also rewrites the legacy void and breeding-edit URLs
 * onto the one real edit/void path (`POST /cattle/:id/events/:eventId/void`,
 * `PATCH /cattle/:id/events/:eventId`). Both routes exist in production; only
 * their legacy URLs are gone. The rewrite resolves the detail row's animal-event
 * header id via Prisma (the legacy URLs carry only the detail id).
 */
const TYPES: Record<string, { type: string; dateKey: string }> = {
  'heat-events': { type: 'HEAT', dateKey: 'heatDateTime' },
  'breeding-events': { type: 'BREEDING', dateKey: 'breedingDate' },
  'pregnancy-diagnoses': { type: 'PREG_CHECK', dateKey: 'diagnosisDate' },
  'calving-events': { type: 'CALVING', dateKey: 'calvingDate' },
  'abortion-events': { type: 'ABORTION', dateKey: 'abortionDate' },
};

/** Legacy URL segment -> Prisma detail model that carries `animalEventId`. */
const DETAIL_MODELS: Record<string, string> = {
  'heat-events': 'heatEvent',
  'breeding-events': 'breedingEvent',
  'pregnancy-diagnoses': 'pregnancyDiagnosis',
  'calving-events': 'calvingEvent',
  'abortion-events': 'abortionEvent',
};

/** Unwrap the event API envelope to what the legacy routes returned. */
function unwrap(
  origJson: (b: unknown) => Response,
  b: unknown,
  key: 'detail' | 'event',
): Response {
  const env = b as { data?: Record<string, unknown> };
  if (env?.data && key in env.data) {
    return origJson({ ...env, data: env.data[key] });
  }
  return origJson(b);
}

export function installLegacyReproShim(app: INestApplication): void {
  const parse = json();
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origJson = res.json.bind(res);
    void (async () => {
      try {
        const url = req.url.split('?')[0];

        // 1) Legacy void: POST /reproduction/{type}-events/:detailId/void
        //    -> POST /cattle/:cattleId/events/:animalEventId/void
        const voidM =
          req.method === 'POST'
            ? /^(\/[^/]+\/[^/]+)\/reproduction\/(heat-events|breeding-events|pregnancy-diagnoses|calving-events|abortion-events)\/([^/]+)\/void\/?$/.exec(
                url,
              )
            : null;
        if (voidM) {
          const header = await findHeader(
            app,
            DETAIL_MODELS[voidM[2]],
            voidM[3],
          );
          if (!header) return next();
          await parseBody(parse, req, res);
          req.url = `${voidM[1]}/cattle/${header.cattleId}/events/${header.animalEventId}/void`;
          return nextWithUnwrap(res, origJson, next, 'event');
        }

        // 2) Legacy breeding edit: PATCH /reproduction/breeding-events/:detailId
        //    -> PATCH /cattle/:cattleId/events/:animalEventId (date + notes only).
        //    Only breeding-events: the suites for the removed rich edits
        //    (heat / pregnancy / calving / dry-off / semen-source) stay skipped.
        const patchM =
          req.method === 'PATCH'
            ? /^(\/[^/]+\/[^/]+)\/reproduction\/breeding-events\/([^/?]+)\/?$/.exec(
                url,
              )
            : null;
        if (patchM) {
          const header = await findHeader(app, 'breedingEvent', patchM[2]);
          if (!header) return next();
          await parseBody(parse, req, res);
          req.url = `${patchM[1]}/cattle/${header.cattleId}/events/${header.animalEventId}`;
          return nextWithUnwrap(res, origJson, next, 'event');
        }

        // 3) Legacy create: POST /reproduction/{type}-events and dry-off.
        if (req.method !== 'POST') return next();
        const m =
          /^(\/[^/]+\/[^/]+)\/reproduction\/(heat-events|breeding-events|pregnancy-diagnoses|calving-events|abortion-events)\/?$/.exec(
            url,
          ) ??
          /^(\/[^/]+\/[^/]+)\/reproduction\/cattle\/([^/]+)\/dry-off\/?$/.exec(
            url,
          );
        if (!m) return next();
        await parseBody(parse, req, res);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const prefix = m[1];
        let cattleId: unknown;
        let spec: { type: string; dateKey: string };
        if (m[2] in TYPES) {
          spec = TYPES[m[2]];
          cattleId = body.cattleId;
        } else {
          spec = { type: 'DRY_OFF', dateKey: 'dryOffDate' };
          cattleId = m[2];
        }
        const { [spec.dateKey]: at, cattleId: _c, ...payload } = body;
        void _c;
        req.url = `${prefix}/cattle/${String(cattleId)}/events`;
        req.body = {
          type: spec.type,
          eventAt: at ?? new Date().toISOString(),
          provenance: 'RECORDED',
          payload,
        };
        return nextWithUnwrap(res, origJson, next, 'detail');
      } catch {
        // Body parse failure or an unexpected lookup error: fall through
        // untouched so the request gets the framework's own response.
        return next();
      }
    })();
  });
}

/** Parse the body once with the shared json parser (promisified). */
function parseBody(
  parse: ReturnType<typeof json>,
  req: Request,
  res: Response,
): Promise<void> {
  return new Promise((resolve, reject) => {
    parse(req, res, (err?: unknown) => {
      if (!err) return resolve();
      // The shim swallows parse errors (the request falls through to the
      // framework's own 400), so a fixed message is enough — no `any`-string.
      reject(new Error('legacy-repro-shim: request body parse failed'));
    });
  });
}

/** Resolve the detail row's animal-event header (id + cattle). */
async function findHeader(
  app: INestApplication,
  model: string,
  detailId: string,
): Promise<{ animalEventId: string; cattleId: string } | null> {
  const prisma = app.get(PrismaService);
  const delegate = (
    prisma as unknown as Record<
      string,
      {
        findFirst(args: {
          where: Record<string, unknown>;
          select: { animalEventId: true; cattleId: true };
        }): Promise<{ animalEventId: string | null; cattleId: string } | null>;
      }
    >
  )[model];
  if (!delegate) return null;
  const row = await delegate.findFirst({
    where: { id: detailId },
    select: { animalEventId: true, cattleId: true },
  });
  if (!row?.animalEventId) return null;
  return { animalEventId: row.animalEventId, cattleId: row.cattleId };
}

/** Attach the envelope unwrap to the response, then continue to the router. */
function nextWithUnwrap(
  res: Response,
  origJson: (b: unknown) => Response,
  next: NextFunction,
  key: 'detail' | 'event',
): void {
  res.json = ((b: unknown) => unwrap(origJson, b, key)) as typeof res.json;
  next();
}

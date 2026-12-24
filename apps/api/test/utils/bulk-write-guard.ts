import { Prisma } from '@prisma/client';

/**
 * Prisma drops `undefined` filters, so `deleteMany({ where: { userId: undefined } })` deletes
 * every row. A spec whose `beforeAll` failed then wipes the shared dev DB from `afterAll`.
 * This makes the e2e app's `deleteMany` / `updateMany` throw instead.
 */
function hasUndefined(value: unknown): boolean {
  if (value === undefined) return true;
  if (value === null || typeof value !== 'object') return false;
  return Object.values(value).some(hasUndefined);
}

export function assertBounded(operation: string, args: unknown): void {
  const where = (args as { where?: unknown } | undefined)?.where;
  if (!where || Object.keys(where).length === 0 || hasUndefined(where)) {
    const error = new Error(
      `Refusing ${operation}: the filter is missing or contains undefined, so it could match every row.`,
    );
    // Many cleanups swallow errors with `.catch()`; still show this one.
    process.stderr.write(`${error.message}\n`);
    throw error;
  }
}

type Delegate = Record<string, (args?: unknown) => unknown>;

export function guardBulkWrites(client: object): void {
  for (const model of Object.values(Prisma.ModelName)) {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    const delegate = (client as Record<string, Delegate>)[key];
    for (const method of ['deleteMany', 'updateMany']) {
      const original = delegate[method].bind(delegate);
      delegate[method] = (args?: unknown) => {
        assertBounded(`${key}.${method}`, args);
        return original(args);
      };
    }
  }
}

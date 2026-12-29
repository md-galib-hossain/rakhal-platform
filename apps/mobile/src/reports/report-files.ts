/**
 * The one folder that holds downloaded report PDFs (`<cache>/reports/`). It is emptied before each share and on every
 * sign-out, session expiry included (`AuthProvider`), so one account's report does not wait in the cache for the next.
 */
import { Directory, Paths } from 'expo-file-system';

export const reportsDirectory = (): Directory => new Directory(Paths.cache, 'reports');

/** Best effort: a cache that cannot be cleared must never block signing out or sharing. */
export function clearReportFiles(): void {
  try {
    const dir = reportsDirectory();
    if (dir.exists) dir.delete();
  } catch {
    // The system empties the cache folder on its own when space runs short.
  }
}

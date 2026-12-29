/**
 * The PDF of one report: downloaded with the session (the server's route is private), written to the app's `reports/`
 * cache folder and handed to the system share sheet, from where it can be saved, printed or sent. The file stays in
 * that folder after sharing (the receiving app may still be reading it) until the next share or sign-out.
 */
import type { ApiClient } from '@rakhal/api-client';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { clearReportFiles, reportsDirectory } from './report-files.ts';

/** Letters of any script stay; path separators, reserved and control characters and spaces become one hyphen. */
export function reportFileName(farmName: string, month: string): string {
  const farm = Array.from(farmName.replace(/[\u0000-\u001f\u007f\\/:*?"<>|#%\s.-]+/g, '-').replace(/^-+|-+$/g, ''))
    .slice(0, 40)
    .join('');
  return `${farm ? `${farm}-` : ''}report-${month.replace(/[^0-9-]/g, '')}.pdf`;
}

export async function shareReportPdf(client: ApiClient, reportId: string, month: string, dialogTitle: string, farmName: string): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const pdf = await client.download(`/reports/${encodeURIComponent(reportId)}/download`);
  clearReportFiles();
  const dir = reportsDirectory();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, reportFileName(farmName, month));
  file.create({ overwrite: true });
  file.write(new Uint8Array(pdf.bytes));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
  return 'shared';
}

/**
 * The PDF of one report: downloaded with the session (the server's route is private), written to the app's cache and
 * handed to the system share sheet, from where it can be saved, printed or sent. Nothing is kept by the app.
 */
import type { ApiClient } from '@rakhal/api-client';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function shareReportPdf(client: ApiClient, reportId: string, month: string, dialogTitle: string): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const pdf = await client.download(`/reports/${encodeURIComponent(reportId)}/download`);
  // The name is what the receiver sees. A server name is never allowed to carry a path.
  const name = (pdf.filename ?? `report-${month}.pdf`).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(new Uint8Array(pdf.bytes));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
  return 'shared';
}

/** Where the PDF goes, what it is called, and that it does not outlive the session (T-20261229-galib-06). */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiClient } from '@rakhal/api-client';
import { screen, waitFor } from '@testing-library/react-native';
import { act } from 'react';
import { Text } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { reportFileName, shareReportPdf } from './report-pdf.ts';

const mockLog: string[] = [];
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => true,
  shareAsync: async (uri: string) => void mockLog.push(`share ${uri}`),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  Directory: class {
    uri: string;
    exists = true;
    constructor(parent: string, name: string) {
      this.uri = `${parent}/${name}`;
    }
    create() {
      mockLog.push(`mkdir ${this.uri}`);
    }
    delete() {
      mockLog.push(`delete ${this.uri}`);
    }
  },
  File: class {
    uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}/${name}`;
    }
    create() {}
    write() {}
  },
}));

afterEach(async () => {
  await act(async () => {});
  mockLog.length = 0;
  restoreMount();
});

describe('report PDF files', () => {
  it('names the file after the farm, without anything that could form a path', () => {
    expect(reportFileName('Demo Farm', '2026-11')).toBe('Demo-Farm-report-2026-11.pdf');
    expect(reportFileName('../a/b\\c: "d"?', '2026-11')).toBe('a-b-c-d-report-2026-11.pdf');
    expect(reportFileName('রহিম ডেইরি', '2026-11')).toBe('রহিম-ডেইরি-report-2026-11.pdf');
    expect(reportFileName(' .. ', '2026-11')).toBe('report-2026-11.pdf');
    expect(Array.from(reportFileName('ক'.repeat(200), '2026-11'))).toHaveLength(40 + '-report-2026-11.pdf'.length);
  });

  it('empties the reports folder before writing the next one', async () => {
    const client = { download: async () => ({ bytes: new ArrayBuffer(4), filename: 'x.pdf' }) } as unknown as ApiClient;
    await shareReportPdf(client, 'r-1', '2026-11', 'Share', 'Demo Farm');
    expect(mockLog).toEqual(['delete cache/reports', 'mkdir cache/reports', 'share cache/reports/Demo-Farm-report-2026-11.pdf']);
  });

  it('empties it when the server expires the session', async () => {
    function Probe() {
      const { status, client } = useAuth();
      if (status === 'signedIn') void client.get('/farms').catch(() => undefined);
      return <Text>{status}</Text>;
    }
    const h = syncHarness({ handler: () => ({ status: 401, json: { success: false, message: 'expired' } }) });
    await mount(
      <h.Tree>
        <Probe />
      </h.Tree>,
    );
    await waitFor(() => screen.getByText('signedOut'));
    await waitFor(() => expect(mockLog).toContain('delete cache/reports'));
  });
});

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Support from '../../app/(tabs)/support.tsx';
import { InboxTab } from '../notifications/InboxTab.tsx';
import { fail, ok, sessionReply, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn() },
  useFocusEffect: () => {},
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: jest.fn() } }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const picker = jest.requireMock('expo-image-picker') as { launchImageLibraryAsync: jest.Mock<(o: unknown) => Promise<unknown>> };
const params = useLocalSearchParams as unknown as jest.Mock<() => Record<string, string>>;

beforeEach(() => {
  params.mockReturnValue({});
  picker.launchImageLibraryAsync.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///cache/shot.png', width: 720, height: 1500 }],
  });
});
afterEach(restoreMount);

const ticket = (id: string) => ({
  id,
  ticket_code: `T-${id.toUpperCase()}`,
  category: 'BUG',
  message: `Message ${id}`,
  status: 'IN_REVIEW',
  resolved_at: null,
  created_at: '2026-12-30T04:00:00.000Z',
  updated_at: '2026-12-30T04:00:00.000Z',
});
const detail = {
  ...ticket('a'),
  screenshot: null,
  updates: [{ status: 'IN_REVIEW', message: 'We are looking at it.', created_at: '2026-12-31T04:00:00.000Z' }],
};
const page = (items: unknown[], endCursor: string | null = null): Reply => ({
  status: 200,
  json: { success: true, data: items, meta: { endCursor, hasNextPage: endCursor !== null } },
});

interface Server {
  list?: (url: string) => Reply;
  post?: () => Reply;
}

async function open({ list = () => page([ticket('a')]), post }: Server = {}) {
  const urls: string[] = [];
  const posts: unknown[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: [] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'WORKER' }]);
    if (method === 'POST' && url.endsWith('/feedback')) {
      posts.push(body);
      return post?.() ?? ok({ id: 'new', ticket_code: 'T-NEW123', status: 'OPEN', created_at: '2026-12-31T05:00:00.000Z' });
    }
    if (url.includes('/feedback/')) return ok(detail);
    if (url.includes('/feedback')) {
      urls.push(url);
      return list(url);
    }
    return ok([]);
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <Support />
    </h.Tree>,
  );
  return { h, urls, posts };
}

async function fillForm(message = 'The milk will not save') {
  await fireEvent.press(screen.getByTestId('support-send'));
  await fireEvent.press(screen.getByTestId('support-category-BUG'));
  await fireEvent.changeText(screen.getByTestId('support-message'), message);
}

describe('SupportScreen', () => {
  it('lists tickets with ID and status, loads the next page once and opens the timeline', async () => {
    const { urls } = await open({ list: (url) => (url.includes('cursor=c2') ? page([ticket('b')]) : page([ticket('a')], 'c2')) });
    await waitFor(() => expect(screen.getByTestId('support-ticket-a')).toBeTruthy());
    expect(screen.getByText('T-A')).toBeTruthy();
    expect(screen.getByText('In review')).toBeTruthy();

    const onEndReached = screen.getByTestId('support-list').props.onEndReached as () => void;
    await act(async () => {
      onEndReached();
      onEndReached();
    });
    await waitFor(() => expect(screen.getByTestId('support-ticket-b')).toBeTruthy());
    expect(urls.filter((u) => u.includes('cursor=c2'))).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('support-ticket-a'));
    await waitFor(() => expect(screen.getByText('We are looking at it.')).toBeTruthy());
    expect(screen.getByTestId('support-step-received')).toBeTruthy();
    expect(screen.getByTestId('support-step-next-RESOLVED')).toBeTruthy();
  });

  it('shows the empty state, and one error with a retry', async () => {
    let broken = true;
    await open({ list: () => (broken ? fail(500) : page([])) });
    await waitFor(() => expect(screen.getByTestId('support-error')).toBeTruthy());
    expect(screen.getAllByText('Try again')).toHaveLength(1);
    broken = false;
    await fireEvent.press(screen.getByTestId('state-action'));
    await waitFor(() => expect(screen.getByTestId('support-empty')).toBeTruthy());
  });

  it('asks for a category and a message, then sends both with the screenshot and shows the ticket ID', async () => {
    const { posts } = await open();
    await fireEvent.press(screen.getByTestId('support-send'));
    await fireEvent.press(screen.getByTestId('support-submit'));
    expect(screen.getByTestId('support-category-error')).toBeTruthy();
    expect(posts).toHaveLength(0);

    const appended = jest.spyOn(FormData.prototype, 'append');
    await fireEvent.press(screen.getByTestId('support-category-BUG'));
    await fireEvent.changeText(screen.getByTestId('support-message'), '  The milk will not save ');
    await fireEvent.press(screen.getByTestId('support-screenshot-add'));
    await waitFor(() => expect(screen.getByTestId('support-screenshot-preview')).toBeTruthy());
    expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.8 });
    await fireEvent.press(screen.getByTestId('support-submit'));

    await waitFor(() => expect(screen.getByTestId('support-sent-code').props.children).toBe('T-NEW123'));
    expect(posts).toHaveLength(1);
    expect(appended.mock.calls.map((c) => c[0])).toEqual(['category', 'message', 'file']);
    expect(appended.mock.calls[1]?.[1]).toBe('The milk will not save');

    await fireEvent.press(screen.getByTestId('support-track'));
    await waitFor(() => expect(screen.getByTestId('support-timeline')).toBeTruthy());
  });

  it('keeps the text when sending fails, and after the sheet is closed', async () => {
    await open({ post: () => 'network' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('support-submit'));
    await waitFor(() => expect(screen.getByTestId('support-send-sheet-error')).toBeTruthy());
    expect(screen.getByTestId('support-message').props.value).toBe('The milk will not save');

    await fireEvent.press(screen.getByTestId('support-send-sheet-cancel'));
    await fireEvent.press(screen.getByTestId('support-send'));
    expect((await screen.findByTestId('support-message')).props.value).toBe('The milk will not save');
  });

  it('says so while offline and does not send', async () => {
    const { h, posts } = await open();
    await fillForm();
    await act(async () => {
      h.setReachable(false);
      h.emitNetwork(false);
      await h.sync().syncNow().catch(() => undefined);
    });
    await waitFor(() => expect(screen.getByTestId('support-send-sheet-notice')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('support-submit'));
    expect(posts).toHaveLength(0);
  });

  it('opens the ticket named by the route and uses the parameter once', async () => {
    params.mockReturnValue({ ticket: 'a' });
    await open();
    await waitFor(() => expect(screen.getByText('We are looking at it.')).toBeTruthy());
    expect(router.setParams).toHaveBeenCalledWith({ ticket: undefined });
  });

  it('opens a ticket from its inbox row, not an animal named in the text', async () => {
    const toTicket = jest.fn();
    const toAnimal = jest.fn();
    const item = {
      id: 'n1',
      type: 'support_ticket_updated',
      priority: 'medium',
      title: 'Update on your report',
      message: 'The Rakhal team updated ticket T-7K4M2X.',
      link: '/support?ticket=f1',
      read: true,
      created_at: '2026-12-31T05:00:00.000Z',
    };
    const h = syncHarness({
      handler: (url) => {
        if (url.endsWith('/auth/refresh')) return sessionReply(1);
        if (url.includes('/notifications')) return ok({ unread_count: 0, notifications: [item], meta: { page: 1, per_page: 20, total: 1 } });
        return ok([]);
      },
    });
    await mount(
      <h.Tree>
        <InboxTab cattleList={[{ id: 'c1', tagNumber: 'T-7' }]} onNavigateToAnimal={toAnimal} onNavigateToTicket={toTicket} />
      </h.Tree>,
    );
    await fireEvent.press(await screen.findByTestId('inbox-item-n1'));
    expect(toTicket).toHaveBeenCalledWith('f1');
    expect(toAnimal).not.toHaveBeenCalled();
    expect(screen.queryByTestId('inbox-item-animal-n1')).toBeNull();
  });
});

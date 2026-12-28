import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { ok, sessionReply, fail, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { AddAnimalModal } from './AddAnimalModal.tsx';
import { CattleDetailScreen } from './CattleDetailScreen.tsx';
import { CattleList } from './CattleList.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), setParams: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({ id: 'c1' })),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
// The native file object: what matters here is that the app builds one from the picked URI.
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: jest.fn() },
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

type Picked = { canceled: boolean; assets: { uri: string; width: number; height: number }[] | null };
const { ImageManipulator } = jest.requireMock('expo-image-manipulator') as { ImageManipulator: { manipulate: jest.Mock } };
const resize = jest.fn();
const picked = (uri: string, width = 1200, height = 1200): Picked => ({ canceled: false, assets: [{ uri, width, height }] });
const picker = jest.requireMock('expo-image-picker') as {
  requestCameraPermissionsAsync: jest.Mock<() => Promise<{ granted: boolean }>>;
  launchCameraAsync: jest.Mock<() => Promise<Picked>>;
  launchImageLibraryAsync: jest.Mock<() => Promise<Picked>>;
};

beforeEach(() => {
  picker.requestCameraPermissionsAsync.mockReset().mockResolvedValue({ granted: true });
  picker.launchCameraAsync.mockReset().mockResolvedValue(picked('file:///cache/camera.jpg'));
  picker.launchImageLibraryAsync.mockReset().mockResolvedValue(picked('file:///cache/gallery.jpg'));
  resize.mockReset();
  ImageManipulator.manipulate.mockReset().mockImplementation(() => ({
    resize,
    release: jest.fn(),
    renderAsync: async () => ({ release: jest.fn(), saveAsync: async () => ({ uri: 'file:///cache/small.jpg' }) }),
  }));
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  appended = jest.spyOn(FormData.prototype, 'append');
});
afterEach(() => {
  cleanup();
  restoreMount();
});

const photo = { asset_id: 'asset-1', thumb_url: 'https://files.test/thumb-1?sig=a', full_url: null };
const newPhoto = { asset_id: 'asset-2', thumb_url: 'https://files.test/thumb-2?sig=b', full_url: null };
const row = { id: 'c1', tagNumber: 'BD-001', name: 'Rupa', gender: 'FEMALE', herdStatus: 'ACTIVE', healthStatus: 'HEALTHY', animalCategory: 'COW' };

interface ServerOptions {
  permissions?: string[];
  hasPhoto?: boolean;
  /** Answer of POST/DELETE on the photo route. */
  photoReply?: Reply;
  /** `/cattle/:id` fails once the photo has changed. */
  detailFailsAfterChange?: boolean;
}

function server({ permissions = ['*'], hasPhoto = false, photoReply, detailFailsAfterChange }: ServerOptions = {}): Handler {
  let changed = false;
  let current = hasPhoto ? photo : null;
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (url.endsWith('/photo')) {
      if (photoReply) return photoReply;
      current = method === 'DELETE' ? null : newPhoto;
      changed = true;
      return ok(method === 'DELETE' ? { removed: true } : newPhoto);
    }
    if (method === 'POST' && url.endsWith('/cattle')) return ok({ id: 'new-1', tagNumber: 'COW-1' });
    if (url.endsWith('/cattle/c1/profile')) return ok(row);
    if (url.endsWith('/cattle/c1')) return changed && detailFailsAfterChange ? fail(500) : ok({ ...row, profile_photo: current });
    if (url.includes('/notifications')) return ok({ unread_count: 0, notifications: [], meta: { page: 1, per_page: 20, total: 0 } });
    if (method === 'GET' && /\/cattle(\?|$)/.test(url)) return ok([{ ...row, profile_photo: current }]);
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
}

type Harness = ReturnType<typeof syncHarness>;
const photoRequests = (h: Harness) => h.api.requests.filter((r) => r.url.endsWith('/photo'));
/** Records what the app puts in a multipart body (restored by `restoreMount`). */
let appended: jest.SpiedFunction<FormData['append']>;
/** The single file the app appended, under the field the API reads, sent as that FormData. */
function sentFile(body: unknown): { field: string; uri: string } {
  expect(body).toBeInstanceOf(FormData);
  expect(appended).toHaveBeenCalledTimes(1);
  const [field, file] = appended.mock.calls[0]!;
  return { field, uri: (file as unknown as { uri: string }).uri };
}

async function openDetail(h: Harness, locale: 'en' | 'bn' = 'en') {
  await mount(
    <h.Tree>
      <ToastProvider>
        <CattleDetailScreen />
      </ToastProvider>
    </h.Tree>,
    { locale },
  );
  await waitFor(() => expect(screen.getByTestId('workspace-avatar')).toBeTruthy());
}

async function addAnimal(h: Harness, onSuccess: (message: string) => void) {
  await mount(
    <h.Tree>
      <AddAnimalModal visible onClose={jest.fn()} onSuccess={onSuccess} />
    </h.Tree>,
  );
  await waitFor(() => expect(screen.getByTestId('add-animal-photo-box')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('add-animal-photo-box'));
  await fireEvent.press(screen.getByTestId('photo-source-gallery'));
  await waitFor(() => expect(screen.getByTestId('add-animal-photo-preview')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('add-animal-tag-input'), 'COW-1');
  await fireEvent.press(screen.getByTestId('add-animal-save-without-history-btn'));
}

describe('Animal photo: add animal', () => {
  it('uploads the picked photo as multipart after the animal is created', async () => {
    const h = syncHarness({ handler: server() });
    const onSuccess = jest.fn();
    await addAnimal(h, onSuccess);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Animal COW-1 added successfully'));
    const posts = h.api.requests.filter((r) => r.method === 'POST' && r.url.includes('/cattle'));
    expect(posts.map((r) => r.url.replace('https://api.test/api/v1', ''))).toEqual(['/cattle', '/cattle/new-1/photo']);
    expect(sentFile(posts[1]!.body)).toEqual({ field: 'file', uri: 'file:///cache/gallery.jpg' });
    expect(posts[1]!.headers['Content-Type']).toBeUndefined();
  });

  it('a failed upload still saves the animal and says the photo is missing', async () => {
    const h = syncHarness({ handler: server({ photoReply: fail(500, 'boom') }) });
    const onSuccess = jest.fn();
    await addAnimal(h, onSuccess);

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith('Animal COW-1 added, but the photo was not uploaded. Add it from the animal page.'),
    );
  });

  it('offers no photo box without cattle.update', async () => {
    const h = syncHarness({ handler: server({ permissions: ['cattle.create', 'cattle.read'] }) });
    await mount(
      <h.Tree>
        <AddAnimalModal visible onClose={jest.fn()} onSuccess={jest.fn()} />
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('add-animal-tag-input')).toBeTruthy());
    expect(screen.queryByTestId('add-animal-photo-box')).toBeNull();
  });
});

describe('Animal photo: detail screen', () => {
  it('adds a photo from the camera and shows it', async () => {
    const h = syncHarness({ handler: server() });
    await openDetail(h);
    expect(screen.queryByTestId('workspace-avatar-image')).toBeNull();
    expect(screen.getByLabelText('Add animal photo')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    expect(screen.queryByTestId('photo-source-remove')).toBeNull();
    await fireEvent.press(screen.getByTestId('photo-source-camera'));

    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());
    expect(screen.getByText('Photo saved')).toBeTruthy();
    const [upload] = photoRequests(h);
    expect(upload!.method).toBe('POST');
    expect(upload!.url).toBe('https://api.test/api/v1/cattle/c1/photo');
    expect(sentFile(upload!.body)).toEqual({ field: 'file', uri: 'file:///cache/camera.jpg' });
  });

  it('changes an existing photo from the gallery without asking for a permission', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByLabelText('Change animal photo')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(screen.getByText('Photo saved')).toBeTruthy());
    expect(photoRequests(h).map((r) => r.method)).toEqual(['POST']);
    expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  });

  it('removes the photo', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-remove'));

    await waitFor(() => expect(screen.queryByTestId('workspace-avatar-image')).toBeNull());
    expect(screen.getByText('Photo removed')).toBeTruthy();
    expect(photoRequests(h).map((r) => r.method)).toEqual(['DELETE']);
  });

  it('reports a failed upload and keeps the old photo', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true, photoReply: fail(500, 'boom') }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(screen.getByText('Could not upload the photo. Please try again.')).toBeTruthy());
    expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy();
  });

  it('says to connect when the upload cannot reach the server', async () => {
    const h = syncHarness({ handler: server({ photoReply: 'network' }) });
    await openDetail(h);

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(screen.getByText('Connect to the internet to change the photo.')).toBeTruthy());
  });

  it('shows a message when camera access is denied', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    const h = syncHarness({ handler: server() });
    await openDetail(h);

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-camera'));

    await waitFor(() => expect(screen.getByTestId('photo-source-error')).toBeTruthy());
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
    expect(photoRequests(h)).toEqual([]);
  });

  it('labels the photo button and the chooser in Bangla', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true }) });
    await openDetail(h, 'bn');
    await waitFor(() => expect(screen.getByLabelText('পশুর ছবি বদলান')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    for (const label of ['ছবি তুলুন', 'গ্যালারি থেকে বাছুন', 'ছবি মুছে ফেলুন']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it('is not a button without cattle.update, but still shows the photo', async () => {
    const h = syncHarness({ handler: server({ permissions: ['cattle.read'], hasPhoto: true }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());
    expect(screen.queryByTestId('header-btn-photo')).toBeNull();
  });
});

describe('Animal photo: a failed reload after a change', () => {
  const avatarUrl = () => (screen.getByTestId('workspace-avatar-image').props.source as { uri: string }[] | { uri: string });
  const detailReads = (h: Harness) => h.api.requests.filter((r) => r.url.endsWith('/cattle/c1')).length;

  it('does not bring a removed photo back', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true, detailFailsAfterChange: true }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-remove'));

    await waitFor(() => expect(detailReads(h)).toBeGreaterThan(1));
    await waitFor(() => expect(screen.queryByTestId('workspace-avatar-image')).toBeNull());
  });

  it('keeps the replacement, not the old photo', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true, detailFailsAfterChange: true }) });
    await openDetail(h);
    await waitFor(() => expect(screen.getByTestId('workspace-avatar-image')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(detailReads(h)).toBeGreaterThan(1));
    await waitFor(() => expect(JSON.stringify(avatarUrl())).toContain('thumb-2'));
  });
});

describe('Animal photo: size before upload', () => {
  it.each([
    ['landscape', 6000, 4000, { width: 1600 }],
    ['portrait', 4000, 6000, { height: 1600 }],
  ])('shrinks a large %s picture to 1600px on its long side', async (_name, width, height, size) => {
    picker.launchImageLibraryAsync.mockResolvedValue(picked('file:///cache/huge.jpg', width, height));
    const h = syncHarness({ handler: server() });
    await openDetail(h);

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(screen.getByText('Photo saved')).toBeTruthy());
    expect(ImageManipulator.manipulate).toHaveBeenCalledWith('file:///cache/huge.jpg');
    expect(resize).toHaveBeenCalledWith(size);
    expect(sentFile(photoRequests(h)[0]!.body).uri).toBe('file:///cache/small.jpg');
  });

  it('sends a small picture as it is', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue(picked('file:///cache/ok.jpg', 1600, 900));
    const h = syncHarness({ handler: server() });
    await openDetail(h);

    await fireEvent.press(screen.getByTestId('header-btn-photo'));
    await fireEvent.press(screen.getByTestId('photo-source-gallery'));

    await waitFor(() => expect(screen.getByText('Photo saved')).toBeTruthy());
    expect(ImageManipulator.manipulate).not.toHaveBeenCalled();
    expect(sentFile(photoRequests(h)[0]!.body).uri).toBe('file:///cache/ok.jpg');
  });
});

describe('Animal photo: list', () => {
  it('shows the thumbnail from the saved list and falls back to the initial when it cannot load', async () => {
    const h = syncHarness({ handler: server({ hasPhoto: true }) });
    await mount(
      <h.Tree>
        <CattleList onSelect={jest.fn()} />
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('cattle-row-c1-avatar-image')).toBeTruthy());

    await fireEvent(screen.getByTestId('cattle-row-c1-avatar-image'), 'error', { nativeEvent: { error: 'expired' } });
    await waitFor(() => expect(screen.queryByTestId('cattle-row-c1-avatar-image')).toBeNull());
    expect(screen.getByTestId('cattle-row-c1-avatar')).toBeTruthy();
  });
});

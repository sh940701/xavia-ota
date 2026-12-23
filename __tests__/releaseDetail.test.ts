import AdmZip from 'adm-zip';
import { createMocks } from 'node-mocks-http';

import { createSessionToken, SESSION_COOKIE_NAME } from '../apiUtils/helpers/AuthHelper';
import { resetReleaseDetailCacheForTest } from '../apiUtils/helpers/ReleaseDetail';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';
import releaseDetailHandler from '../pages/api/release-detail';

jest.mock('../apiUtils/storage/StorageFactory');

// A release zip the way the publish script builds it: one bundle and one asset per platform.
const releaseZip = (bundles: { ios: string; android: string }, version = '2.8.3'): Buffer => {
  const zip = new AdmZip();
  const fileMetadata: Record<string, unknown> = {};
  for (const platform of ['ios', 'android'] as const) {
    const bundle = `_expo/static/js/${platform}/index-${bundles[platform]}.hbc`;
    zip.addFile(bundle, Buffer.alloc(platform === 'ios' ? 300 : 500));
    zip.addFile(`assets/${platform}-icon`, Buffer.alloc(40));
    fileMetadata[platform] = { bundle, assets: [{ path: `assets/${platform}-icon`, ext: 'png' }] };
  }
  zip.addFile('metadata.json', Buffer.from(JSON.stringify({ version: 0, fileMetadata })));
  zip.addFile('expoconfig.json', Buffer.from(JSON.stringify({ version })));
  return zip.toBuffer();
};

describe('Release detail API', () => {
  const originalEnv = process.env;
  const files: Record<string, Buffer> = {};
  const storage = {
    downloadFile: jest.fn(async (path: string) => {
      if (!files[path]) throw new Error(`no such file: ${path}`);
      return files[path];
    }),
    fileExists: jest.fn(async (path: string) => path in files),
    listFiles: jest.fn(async (directory: string) =>
      Object.keys(files)
        .filter((path) => path.startsWith(`${directory}/`))
        .map((path) => ({ name: path.slice(directory.length + 1) }))
    ),
  };

  const get = async (query: Record<string, string>, cookie = true) => {
    const { req, res } = createMocks({
      method: 'GET',
      query,
      headers: cookie
        ? { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(createSessionToken())}` }
        : {},
    });
    await releaseDetailHandler(req, res);
    return { status: res._getStatusCode(), body: JSON.parse(res._getData()) };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    resetReleaseDetailCacheForTest();
    for (const path of Object.keys(files)) delete files[path];
    files['updates/2.8.3/20261222182224.zip'] = releaseZip({ ios: 'aaa', android: 'bbb' });
    files['updates/2.8.3/20261222182840.zip'] = releaseZip({ ios: 'aaa', android: 'ccc' });
    files['updates/2.8.3/backup.zip'] = Buffer.from('not a release');
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(storage);
    process.env = {
      ...originalEnv,
      ADMIN_PASSWORD: 'admin-password',
      ADMIN_SESSION_SECRET: 'session-secret',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects other methods and requests without a session', async () => {
    const { req, res } = createMocks({ method: 'POST' });
    await releaseDetailHandler(req, res);
    expect(res._getStatusCode()).toBe(405);

    expect((await get({ runtimeVersion: '2.8.3', release: '20261222182840' }, false)).status).toBe(
      401
    );
    expect(storage.downloadFile).not.toHaveBeenCalled();
  });

  it('rejects a runtime version or a release that is not a plain name', async () => {
    expect((await get({ runtimeVersion: '../etc', release: '20261222182840' })).status).toBe(400);
    expect((await get({ runtimeVersion: '2.8.3', release: '../../secret' })).status).toBe(400);
    expect((await get({ runtimeVersion: '2.8.3' })).status).toBe(400);
    expect(storage.downloadFile).not.toHaveBeenCalled();
  });

  it('answers 404 for a release that is not in storage', async () => {
    const { status } = await get({ runtimeVersion: '2.8.3', release: '20200101000000' });
    expect(status).toBe(404);
  });

  it('describes both platforms and compares each bundle with the release before', async () => {
    const { status, body } = await get({ runtimeVersion: '2.8.3', release: '20261222182840' });

    expect(status).toBe(200);
    expect(body).toEqual({
      appVersion: '2.8.3',
      previous: '20261222182224',
      ios: {
        bundle: '_expo/static/js/ios/index-aaa.hbc',
        bundleSize: 300,
        assetCount: 1,
        assetsSize: 40,
        sameAsPrevious: true,
      },
      android: {
        bundle: '_expo/static/js/android/index-ccc.hbc',
        bundleSize: 500,
        assetCount: 1,
        assetsSize: 40,
        sameAsPrevious: false,
      },
    });
  });

  it('has nothing to compare the first release of a runtime with', async () => {
    const { body } = await get({ runtimeVersion: '2.8.3', release: '20261222182224' });

    expect(body.previous).toBeNull();
    expect(body.ios.sameAsPrevious).toBeNull();
    expect(body.android.sameAsPrevious).toBeNull();
  });

  it('still describes a release when the one before cannot be read', async () => {
    files['updates/2.8.3/20261222182224.zip'] = Buffer.from('broken');

    const { status, body } = await get({ runtimeVersion: '2.8.3', release: '20261222182840' });

    expect(status).toBe(200);
    expect(body.previous).toBe('20261222182224');
    expect(body.android.sameAsPrevious).toBeNull();
  });

  it('holds one zip at a time, however many releases are asked for at once', async () => {
    let open = 0;
    let most = 0;
    storage.downloadFile.mockImplementation(async (path: string) => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      return files[path];
    });

    await Promise.all([
      get({ runtimeVersion: '2.8.3', release: '20261222182840' }),
      get({ runtimeVersion: '2.8.3', release: '20261222182224' }),
    ]);

    expect(most).toBe(1);
  });

  it('reads each zip from storage once', async () => {
    await get({ runtimeVersion: '2.8.3', release: '20261222182840' });
    await get({ runtimeVersion: '2.8.3', release: '20261222182840' });
    await get({ runtimeVersion: '2.8.3', release: '20261222182224' });

    expect(storage.downloadFile).toHaveBeenCalledTimes(2);
  });

  it('answers 500 for a zip it cannot read, and reads it again the next time', async () => {
    files['updates/2.8.3/20261223000000.zip'] = Buffer.from('broken');

    expect((await get({ runtimeVersion: '2.8.3', release: '20261223000000' })).status).toBe(500);
    files['updates/2.8.3/20261223000000.zip'] = releaseZip({ ios: 'aaa', android: 'ddd' });
    expect((await get({ runtimeVersion: '2.8.3', release: '20261223000000' })).status).toBe(200);
  });
});

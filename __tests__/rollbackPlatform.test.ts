import AdmZip from 'adm-zip';
import { createMocks } from 'node-mocks-http';

import { DatabaseFactory } from '../apiUtils/database/DatabaseFactory';
import { createSessionToken, SESSION_COOKIE_NAME } from '../apiUtils/helpers/AuthHelper';
import { ReleaseHelper } from '../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';
import rollbackPlatformHandler from '../pages/api/rollback-platform';

jest.mock('../apiUtils/database/DatabaseFactory');
jest.mock('../apiUtils/storage/StorageFactory');
// The real ones, with a way in for a test: to damage the zip that was composed, and to shorten
// the upload deadline.
const mockHooks: { damage: ((zip: Buffer) => void) | null; uploadDeadlineMs: number | null } = {
  damage: null,
  uploadDeadlineMs: null,
};
jest.mock('adm-zip', () => {
  const Real = jest.requireActual('adm-zip');
  return function (...args: unknown[]) {
    const zip = new Real(...args);
    const toBufferPromise = zip.toBufferPromise;
    zip.toBufferPromise = async () => {
      const buffer = await toBufferPromise.call(zip);
      mockHooks.damage?.(buffer);
      return buffer;
    };
    return zip;
  };
});
jest.mock('../apiUtils/helpers/withDeadline', () => {
  const actual = jest.requireActual('../apiUtils/helpers/withDeadline');
  return {
    ...actual,
    withDeadline: (promise: Promise<unknown>, ms: number, label: string) =>
      actual.withDeadline(
        promise,
        label.startsWith('upload of') ? mockHooks.uploadDeadlineMs ?? ms : ms,
        label
      ),
  };
});

const bundleOf = (platform: string, name: string) =>
  `_expo/static/js/${platform}/index-${name}.hbc`;

// A release zip the way the publish script builds it. Every release also holds one asset that
// only it has, per platform, and its own expoconfig.json.
const releaseZip = (name: string, bundles: { ios: string; android: string }): Buffer => {
  const zip = new AdmZip();
  const fileMetadata: Record<string, unknown> = {};
  for (const platform of ['ios', 'android'] as const) {
    const bundle = bundleOf(platform, bundles[platform]);
    zip.addFile(bundle, Buffer.from(`${platform} bundle ${bundles[platform]}`));
    zip.addFile('assets/shared', Buffer.from('shared'));
    zip.addFile(`assets/${platform}-${name}`, Buffer.from(`${platform} asset of ${name}`));
    fileMetadata[platform] = {
      bundle,
      assets: [
        { path: 'assets/shared', ext: 'png' },
        { path: `assets/${platform}-${name}`, ext: 'png' },
      ],
    };
  }
  zip.addFile('metadata.json', Buffer.from(JSON.stringify({ version: 0, fileMetadata })));
  zip.addFile('expoconfig.json', Buffer.from(JSON.stringify({ name })));
  return zip.toBuffer();
};

describe('Platform rollback API', () => {
  const originalEnv = process.env;
  const OLD = '20261222100000';
  const LIVE = '20261222110000';
  const files: Record<string, Buffer> = {};
  const rows: Record<string, { commitHash: string; commitMessage: string }> = {};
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
    uploadFile: jest.fn(async (path: string, file: Buffer) => {
      files[path] = file;
      return path;
    }),
  };
  const database = {
    listReleases: jest.fn(async () => Object.keys(rows).map((path) => ({ path, ...rows[path] }))),
    createRelease: jest.fn(async (release: unknown) => release),
  };

  const post = async (body: Record<string, unknown>, cookie = true) => {
    const { req, res } = createMocks({
      method: 'POST',
      body,
      headers: cookie
        ? { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(createSessionToken())}` }
        : {},
    });
    await rollbackPlatformHandler(req, res);
    return { status: res._getStatusCode(), body: JSON.parse(res._getData()) };
  };
  const rollBack = (platform = 'ios', release = OLD) =>
    post({ runtimeVersion: '2.8.3', release, platform });
  const written = () => storage.uploadFile.mock.calls;

  beforeEach(() => {
    jest.clearAllMocks();
    mockHooks.damage = null;
    mockHooks.uploadDeadlineMs = null;
    ZipHelper.resetCacheForTest();
    for (const path of Object.keys(files)) delete files[path];
    for (const path of Object.keys(rows)) delete rows[path];
    files[`updates/2.8.3/${OLD}.zip`] = releaseZip('old', { ios: 'ios1', android: 'and1' });
    files[`updates/2.8.3/${LIVE}.zip`] = releaseZip('live', { ios: 'ios2', android: 'and2' });
    files['updates/2.8.3/backup.zip'] = Buffer.from('not a release');
    rows[`updates/2.8.3/${OLD}.zip`] = { commitHash: 'abc123', commitMessage: 'first' };
    rows[`updates/2.8.3/${LIVE}.zip`] = { commitHash: 'def456', commitMessage: 'second' };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(storage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(database);
    process.env = {
      ...originalEnv,
      ADMIN_PASSWORD: 'admin-password',
      ADMIN_SESSION_SECRET: 'session-secret',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects other methods, requests without a session and bad input', async () => {
    const { req, res } = createMocks({ method: 'GET' });
    await rollbackPlatformHandler(req, res);
    expect(res._getStatusCode()).toBe(405);

    expect(
      (await post({ runtimeVersion: '2.8.3', release: OLD, platform: 'ios' }, false)).status
    ).toBe(401);
    for (const body of [
      { runtimeVersion: '../2.8.3', release: OLD, platform: 'ios' },
      { runtimeVersion: ['2.8.3'], release: OLD, platform: 'ios' },
      { runtimeVersion: '2.8.3', release: `${OLD}/../x`, platform: 'ios' },
      { runtimeVersion: '2.8.3', release: OLD, platform: 'web' },
      { runtimeVersion: '2.8.3', release: OLD },
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(written()).toHaveLength(0);
  });

  it('publishes the old bundle of one platform with the live bundle of the other', async () => {
    const invalidate = jest.spyOn(UpdateHelper, 'invalidateLatest');

    const { status, body } = await rollBack('ios');

    expect(status).toBe(200);
    expect(written()).toHaveLength(1);
    const [path, buffer] = written()[0];
    expect(body.newPath).toBe(path);
    const stamp = /^updates\/2\.8\.3\/(\d{14})\.zip$/.exec(path)?.[1] ?? '';
    expect(stamp > LIVE).toBe(true);

    const zip = new AdmZip(buffer);
    const text = (name: string) => zip.getEntry(name)?.getData().toString();
    const { fileMetadata } = JSON.parse(text('metadata.json') ?? '{}');
    expect(fileMetadata.ios.bundle).toBe(bundleOf('ios', 'ios1'));
    expect(fileMetadata.android.bundle).toBe(bundleOf('android', 'and2'));
    expect(text(bundleOf('ios', 'ios1'))).toBe('ios bundle ios1');
    expect(text(bundleOf('android', 'and2'))).toBe('android bundle and2');
    // Only what the two platforms point at, and the configuration of the release rolled back to.
    expect(
      zip
        .getEntries()
        .map((entry) => entry.entryName)
        .sort()
    ).toEqual(
      [
        'metadata.json',
        'expoconfig.json',
        bundleOf('ios', 'ios1'),
        bundleOf('android', 'and2'),
        'assets/shared',
        'assets/ios-old',
        'assets/android-live',
      ].sort()
    );
    expect(text('assets/ios-old')).toBe('ios asset of old');
    expect(text('assets/android-live')).toBe('android asset of live');
    expect(JSON.parse(text('expoconfig.json') ?? '{}')).toEqual({ name: 'old' });

    expect(invalidate).toHaveBeenCalledWith('2.8.3');
    expect(database.createRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        path,
        runtimeVersion: '2.8.3',
        commitHash: 'abc123',
        commitMessage: `[ios only, android <- ${LIVE}] rollback to ${OLD}: first`,
        updateId: ReleaseHelper.updateId(zip.getEntry('metadata.json')!.getData(), stamp),
      })
    );
  });

  it('rolls back android and names the release without the prefixes its source carried', async () => {
    rows[
      `updates/2.8.3/${OLD}.zip`
    ].commitMessage = `rollback to 20261221000000: [android only, ios <- 20261220000000] first`;

    const { status } = await rollBack('android');

    expect(status).toBe(200);
    const { fileMetadata } = JSON.parse(
      new AdmZip(written()[0][1]).getEntry('metadata.json')!.getData().toString()
    );
    expect(fileMetadata.android.bundle).toBe(bundleOf('android', 'and1'));
    expect(fileMetadata.ios.bundle).toBe(bundleOf('ios', 'ios2'));
    expect(database.createRelease.mock.calls[0][0]).toMatchObject({
      commitMessage: `[android only, ios <- ${LIVE}] rollback to ${OLD}: first`,
    });
  });

  it('refuses, and writes nothing, when there is nothing to roll back', async () => {
    // The live release itself, a release that does not exist, and one without a database row.
    expect((await rollBack('ios', LIVE)).status).toBe(409);
    expect((await rollBack('ios', '20261222090000')).status).toBe(409);
    delete rows[`updates/2.8.3/${OLD}.zip`];
    expect((await rollBack('ios')).status).toBe(409);

    // The platform already serves that bundle.
    rows[`updates/2.8.3/${OLD}.zip`] = { commitHash: 'abc123', commitMessage: 'first' };
    files[`updates/2.8.3/${LIVE}.zip`] = releaseZip('live', { ios: 'ios1', android: 'and2' });
    expect((await rollBack('ios')).status).toBe(409);

    expect(written()).toHaveLength(0);
    expect(database.createRelease).not.toHaveBeenCalled();
  });

  it('writes nothing when a file the new release needs is missing', async () => {
    const broken = new AdmZip(files[`updates/2.8.3/${OLD}.zip`]);
    broken.deleteFile('assets/ios-old');
    files[`updates/2.8.3/${OLD}.zip`] = broken.toBuffer();

    expect((await rollBack('ios')).status).toBe(500);
    expect(written()).toHaveLength(0);
  });

  it('fails on a damaged file, writes nothing, and works again once the release is repaired', async () => {
    const path = `updates/2.8.3/${OLD}.zip`;
    const sound = files[path];
    const damaged = Buffer.from(sound);
    const entry = new AdmZip(damaged).getEntry(bundleOf('ios', 'ios1'))!;
    entry.getData(); // reads the local header, which says where the stream starts
    const start = (entry.header as unknown as { realDataOffset: number }).realDataOffset;
    damaged.fill(0xff, start, start + entry.header.compressedSize);
    files[path] = damaged;

    expect((await rollBack('ios')).status).toBe(500);
    expect(written()).toHaveLength(0);

    ZipHelper.resetCacheForTest();
    files[path] = sound;
    expect((await rollBack('ios')).status).toBe(200);
  });

  it('fails on a stored file that does not match its checksum', async () => {
    // Stored, not deflated, so it inflates without an error: only a checksum can tell, the
    // entry's own or the read-back against the source.
    const zip = new AdmZip(files[`updates/2.8.3/${OLD}.zip`]);
    zip.deleteFile('assets/ios-old');
    zip.addFile('assets/ios-old', Buffer.from('ios asset of old'));
    zip.getEntry('assets/ios-old')!.header.method = 0;
    const damaged = zip.toBuffer();
    const entry = new AdmZip(damaged).getEntry('assets/ios-old')!;
    entry.getData();
    const start = (entry.header as unknown as { realDataOffset: number }).realDataOffset;
    damaged[start] ^= 0xff;
    files[`updates/2.8.3/${OLD}.zip`] = damaged;

    expect((await rollBack('ios')).status).toBe(500);
    expect(written()).toHaveLength(0);
  });

  it('writes nothing when the composed zip does not read back', async () => {
    mockHooks.damage = (zip) => {
      const entry = new AdmZip(zip).getEntry(bundleOf('android', 'and2'))!;
      entry.getData();
      const start = (entry.header as unknown as { realDataOffset: number }).realDataOffset;
      zip.fill(0xff, start, start + entry.header.compressedSize);
    };

    expect((await rollBack('ios')).status).toBe(500);
    expect(written()).toHaveLength(0);
  });

  it('gives up on an upload that never ends, and can run again', async () => {
    mockHooks.uploadDeadlineMs = 20;
    storage.uploadFile.mockImplementationOnce(() => new Promise(() => undefined));

    expect((await rollBack('ios')).status).toBe(500);
    expect(database.createRelease).not.toHaveBeenCalled();
    expect((await rollBack('ios')).status).toBe(200);
  });

  it('cuts a long message to 255 characters', async () => {
    rows[`updates/2.8.3/${OLD}.zip`].commitMessage = 'm'.repeat(400);

    expect((await rollBack('ios')).status).toBe(200);
    const { commitMessage } = database.createRelease.mock.calls[0][0] as { commitMessage: string };
    expect(commitMessage).toHaveLength(255);
    expect(commitMessage.startsWith(`[ios only, android <- ${LIVE}] rollback to ${OLD}: mmm`)).toBe(
      true
    );
  });

  it('refuses when another release went live while it was composing', async () => {
    const list = storage.listFiles.getMockImplementation()!;
    storage.listFiles
      .mockImplementationOnce(list)
      .mockImplementationOnce(async (directory) => [
        ...(await list(directory)),
        { name: '20261222120000.zip' },
      ]);

    expect((await rollBack('ios')).status).toBe(409);
    expect(written()).toHaveLength(0);
  });

  it('composes one release at a time', async () => {
    const answers = await Promise.all([rollBack('ios'), rollBack('android')]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(written()).toHaveLength(1);
  });
});

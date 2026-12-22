import AdmZip from 'adm-zip';
import { createMocks } from 'node-mocks-http';
import FormData from 'form-data';

import { ConfigHelper } from '../apiUtils/helpers/ConfigHelper';
import { UpdateHelper, NoUpdateAvailableError } from '../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { HashHelper } from '../apiUtils/helpers/HashHelper';
import manifestEndpoint, { resetManifestCacheForTest } from '../pages/api/manifest';
import { DatabaseFactory } from '../apiUtils/database/DatabaseFactory';
import { DatabaseInterface, Release } from '../apiUtils/database/DatabaseInterface';

jest.mock('../apiUtils/helpers/UpdateHelper');
jest.mock('../apiUtils/helpers/ZipHelper');
jest.mock('../apiUtils/helpers/ConfigHelper');
jest.mock('../apiUtils/helpers/HashHelper');
jest.mock('../apiUtils/database/DatabaseFactory');
jest.mock('form-data');

describe('Manifest API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetManifestCacheForTest();
  });

  it('should return 405 for non-GET requests', async () => {
    const { req, res } = createMocks({ method: 'POST' });
    await manifestEndpoint(req, res);
    expect(res._getStatusCode()).toBe(405);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should return 400 for invalid platform', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'web',
        'expo-runtime-version': '1.0.0',
      },
    });
    await manifestEndpoint(req, res);
    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should return 400 for missing runtime version', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
      },
    });
    await manifestEndpoint(req, res);
    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should return NoUpdateAvailable when user is already running the latest release', async () => {
    // Mock database to return a release with matching updateId
    const mockRelease: Release = {
      id: 'release-id',
      runtimeVersion: '1.0.0',
      path: 'path/to/update.zip',
      timestamp: '2024-03-20T00:00:00Z',
      commitHash: 'abc123',
      commitMessage: 'Test commit',
      updateId: 'test-update-id',
    };

    const mockDatabase = {
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(mockRelease),
    } as unknown as DatabaseInterface;

    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
      'path/to/update'
    );

    // Mock NoUpdateAvailable directive
    const mockNoUpdateDirective = { type: 'noUpdateAvailable' };
    (UpdateHelper.createNoUpdateAvailableDirectiveAsync as jest.Mock).mockResolvedValue(
      mockNoUpdateDirective
    );

    // Mock FormData
    const mockFormData = {
      append: jest.fn(),
      getBoundary: jest.fn().mockReturnValue('boundary'),
      getBuffer: jest.fn().mockReturnValue(Buffer.from('mock-form-data')),
    };
    (FormData as unknown as jest.Mock).mockImplementation(() => mockFormData);

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-protocol-version': '1',
        'expo-current-update-id': 'test-update-id', // Same as the release updateId
      },
    });

    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).toHaveBeenCalled();
    expect(mockFormData.append).toHaveBeenCalledWith(
      'directive',
      JSON.stringify(mockNoUpdateDirective),
      expect.any(Object)
    );
  });

  it('should handle normal update successfully', async () => {
    // Mock database to return a release with different updateId
    const mockRelease: Release = {
      id: 'release-id',
      runtimeVersion: '1.0.0',
      path: 'path/to/update.zip',
      timestamp: '2024-03-20T00:00:00Z',
      commitHash: 'abc123',
      commitMessage: 'Test commit',
      updateId: 'different-update-id',
    };

    const mockDatabase = {
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(mockRelease),
      getReleaseByPath: jest.fn().mockResolvedValue(mockRelease),
      createTracking: jest.fn().mockResolvedValue(undefined),
    } as unknown as DatabaseInterface;

    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    const mockMetadata = {
      metadataJson: {
        fileMetadata: {
          ios: {
            assets: [{ path: 'test.png', ext: '.png' }],
            bundle: 'bundle.js',
          },
        },
      },
      createdAt: '2024-03-20T00:00:00Z',
      id: 'test-id',
    };

    // Mock UUID conversion
    const mockUUID = 'test-uuid';
    (HashHelper.convertSHA256HashToUUID as jest.Mock).mockReturnValue(mockUUID);

    // Mock UpdateHelper methods
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
      'path/to/update'
    );
    (UpdateHelper.getMetadataAsync as jest.Mock).mockResolvedValue(mockMetadata);
    (UpdateHelper.getAssetMetadataAsync as jest.Mock).mockResolvedValue({
      hash: 'hash',
      key: 'key',
      fileExtension: '.ext',
      contentType: 'contentType',
      url: 'url',
    });

    // Mock ConfigHelper
    (ConfigHelper.getExpoConfigAsync as jest.Mock).mockResolvedValue({});

    // Mock ZipHelper
    const mockZip = {
      getEntry: jest.fn().mockReturnValue(null),
    };
    (ZipHelper.getZipFromStorage as jest.Mock).mockResolvedValue(mockZip as unknown as AdmZip);

    // Mock FormData
    const mockFormData = {
      append: jest.fn(),
      getBoundary: jest.fn().mockReturnValue('boundary'),
      getBuffer: jest.fn().mockReturnValue(Buffer.from('mock-form-data')),
    };
    (FormData as unknown as jest.Mock).mockImplementation(() => mockFormData);

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-protocol-version': '1',
        'expo-current-update-id': 'current-update-id', // Different from the release updateId
      },
    });

    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(mockDatabase.createTracking).toHaveBeenCalled();
    expect(mockFormData.append).toHaveBeenCalledWith(
      'manifest',
      expect.any(String),
      expect.any(Object)
    );
  });

  it('should handle rollback update successfully', async () => {
    // Mock database
    const mockDatabase = {
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(null),
    } as unknown as DatabaseInterface;

    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    // Mock UpdateHelper methods
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
      'path/to/update'
    );
    (UpdateHelper.createRollBackDirectiveAsync as jest.Mock).mockResolvedValue({
      type: 'rollBackToEmbedded',
      parameters: {
        commitTime: '2024-03-20T00:00:00Z',
      },
    });

    // Mock ZipHelper to indicate rollback
    const mockZip = {
      getEntry: jest.fn().mockReturnValue({ name: 'rollback' }), // Return non-null to indicate rollback
    };
    (ZipHelper.getZipFromStorage as jest.Mock).mockResolvedValue(mockZip as unknown as AdmZip);

    // Mock FormData
    const mockFormData = {
      append: jest.fn(),
      getBoundary: jest.fn().mockReturnValue('boundary'),
      getBuffer: jest.fn().mockReturnValue(Buffer.from('mock-form-data')),
    };
    (FormData as unknown as jest.Mock).mockImplementation(() => mockFormData);

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-protocol-version': '1',
        'expo-current-update-id': 'current-id',
        'expo-embedded-update-id': 'embedded-id',
      },
    });

    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(UpdateHelper.createRollBackDirectiveAsync).toHaveBeenCalled();
    expect(mockFormData.append).toHaveBeenCalledWith(
      'directive',
      expect.any(String),
      expect.any(Object)
    );
  });

  it('should return NoUpdateAvailable when current update matches latest', async () => {
    // Mock database
    const mockDatabase = {
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(null),
    } as unknown as DatabaseInterface;

    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    // Mock UpdateHelper methods
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
      'path/to/update'
    );

    const mockMetadata = {
      metadataJson: { fileMetadata: { ios: {} } },
      createdAt: '2024-03-20T00:00:00Z',
      id: 'test-id',
    };
    (UpdateHelper.getMetadataAsync as jest.Mock).mockResolvedValue(mockMetadata);

    // Mock UUID conversion to match current update ID
    (HashHelper.convertSHA256HashToUUID as jest.Mock).mockReturnValue('current-update-id');

    // Mock NoUpdateAvailable directive
    const mockNoUpdateDirective = { type: 'noUpdateAvailable' };
    (UpdateHelper.createNoUpdateAvailableDirectiveAsync as jest.Mock).mockResolvedValue(
      mockNoUpdateDirective
    );

    // Mock ZipHelper
    const mockZip = {
      getEntry: jest.fn().mockReturnValue(null), // Not a rollback
    };
    (ZipHelper.getZipFromStorage as jest.Mock).mockResolvedValue(mockZip as unknown as AdmZip);

    // Mock FormData
    const mockFormData = {
      append: jest.fn(),
      getBoundary: jest.fn().mockReturnValue('boundary'),
      getBuffer: jest.fn().mockReturnValue(Buffer.from('mock-form-data')),
    };
    (FormData as unknown as jest.Mock).mockImplementation(() => mockFormData);

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-protocol-version': '1',
        'expo-current-update-id': 'current-update-id', // Will match the converted hash
      },
    });

    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).toHaveBeenCalled();
  });

  it('should handle NoUpdateAvailable error from UpdateHelper', async () => {
    // Mock database
    const mockDatabase = {
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(null),
    } as unknown as DatabaseInterface;

    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    // Mock UpdateHelper to throw NoUpdateAvailableError
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockRejectedValue(
      new NoUpdateAvailableError()
    );

    // Mock NoUpdateAvailable directive
    const mockNoUpdateDirective = { type: 'noUpdateAvailable' };
    (UpdateHelper.createNoUpdateAvailableDirectiveAsync as jest.Mock).mockResolvedValue(
      mockNoUpdateDirective
    );

    // Mock FormData
    const mockFormData = {
      append: jest.fn(),
      getBoundary: jest.fn().mockReturnValue('boundary'),
      getBuffer: jest.fn().mockReturnValue(Buffer.from('mock-form-data')),
    };
    (FormData as unknown as jest.Mock).mockImplementation(() => mockFormData);

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-protocol-version': '1',
      },
    });

    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).toHaveBeenCalled();
  });

  describe('manifest cache', () => {
    const getAsset = UpdateHelper.getAssetMetadataAsync as jest.Mock;
    const sign = HashHelper.signRSASHA256 as jest.Mock;
    const createTracking = jest.fn();
    const append = jest.fn();

    const request = async (headers: Record<string, string> = {}) => {
      const { req, res } = createMocks({
        method: 'GET',
        headers: {
          'expo-platform': 'ios',
          'expo-runtime-version': '1.0.0',
          'expo-protocol-version': '1',
          ...headers,
        },
      });
      await manifestEndpoint(req, res);
      return res;
    };
    const sent = () => append.mock.calls.filter(([name]) => name === 'manifest');

    beforeEach(() => {
      (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
        getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue(null),
        getReleaseByPath: jest.fn().mockResolvedValue({ id: 'release-id' }),
        createTracking,
      });
      (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
        'updates/1.0.0/20261222051033'
      );
      const platformMetadata = { assets: [{ path: 'test.png', ext: 'png' }], bundle: 'b.js' };
      (UpdateHelper.getMetadataAsync as jest.Mock).mockResolvedValue({
        metadataJson: { fileMetadata: { ios: platformMetadata, android: platformMetadata } },
        createdAt: '2026-12-22T05:10:33.000Z',
        id: 'test-id',
      });
      getAsset.mockImplementation(async ({ filePath, platform }) => ({
        key: filePath,
        url: `${platform}/${filePath}`,
      }));
      (HashHelper.convertSHA256HashToUUID as jest.Mock).mockReturnValue('test-uuid');
      (ConfigHelper.getExpoConfigAsync as jest.Mock).mockResolvedValue({});
      (ConfigHelper.getPrivateKey as jest.Mock).mockReturnValue('private-key');
      sign.mockReturnValue('signature');
      (ZipHelper.getZipFromStorage as jest.Mock).mockResolvedValue({ getEntry: () => null });
      (FormData as unknown as jest.Mock).mockImplementation(() => ({
        append,
        getBoundary: () => 'boundary',
        getBuffer: () => Buffer.from('mock-form-data'),
      }));
    });

    it('builds the manifest of a release once and still tracks every download', async () => {
      await request();
      await request();

      expect(getAsset).toHaveBeenCalledTimes(2);
      expect(sent()).toHaveLength(2);
      expect(sent()[1][1]).toBe(sent()[0][1]);
      expect(createTracking).toHaveBeenCalledTimes(2);
    });

    it('builds once for concurrent first requests', async () => {
      (ConfigHelper.getExpoConfigAsync as jest.Mock).mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({}), 5))
      );

      await Promise.all(Array.from({ length: 10 }, () => request()));

      expect(ConfigHelper.getExpoConfigAsync).toHaveBeenCalledTimes(1);
      expect(getAsset).toHaveBeenCalledTimes(2);
      expect(sent()).toHaveLength(10);
    });

    it('does not remember a failed build', async () => {
      (ConfigHelper.getExpoConfigAsync as jest.Mock).mockRejectedValueOnce(new Error('broken'));

      expect((await request())._getStatusCode()).toBe(404);
      expect((await request())._getStatusCode()).toBe(200);
    });

    it('builds another platform separately', async () => {
      await request();
      await request({ 'expo-platform': 'android' });

      expect(getAsset).toHaveBeenCalledTimes(4);
      expect(JSON.parse(sent()[1][1]).launchAsset.url).toBe('android/b.js');
    });

    it('signs a cached manifest when a signature is first asked for, and only then', async () => {
      await request();
      expect(sign).not.toHaveBeenCalled();

      await request({ 'expo-expect-signature': 'sig' });
      await request({ 'expo-expect-signature': 'sig' });

      expect(sign).toHaveBeenCalledTimes(1);
      expect(sign).toHaveBeenCalledWith(sent()[0][1], 'private-key');
      expect(sent()[2][2].header['expo-signature']).toBeDefined();
    });

    it('answers noUpdateAvailable from a cached manifest', async () => {
      await request();
      await request({ 'expo-current-update-id': 'test-uuid' });

      expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).toHaveBeenCalled();
      expect(sent()).toHaveLength(1);
    });

    it('keeps the served update when tracking the download fails', async () => {
      createTracking.mockRejectedValueOnce(new Error('connection refused'));

      const res = await request();

      expect(res._getStatusCode()).toBe(200);
    });

    it('sends the whole update while the tracking insert never settles', async () => {
      createTracking.mockReturnValueOnce(new Promise(() => {}));
      const { req, res } = createMocks({
        method: 'GET',
        headers: {
          'expo-platform': 'ios',
          'expo-runtime-version': '1.0.0',
          'expo-protocol-version': '1',
        },
      });

      // Never settles, because the handler is still waiting on the insert.
      void manifestEndpoint(req, res);
      for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));

      expect(createTracking).toHaveBeenCalled();
      expect(res._isEndCalled()).toBe(true);
      expect(res._getStatusCode()).toBe(200);
      expect(sent()).toHaveLength(1);
    });

    const rowFor = (stamp: string) => {
      (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
        getLatestReleaseRecordForRuntimeVersion: jest
          .fn()
          .mockResolvedValue({ updateId: 'id-a', path: `updates/1.0.0/${stamp}.zip` }),
        getReleaseByPath: jest.fn().mockResolvedValue(null),
      });
    };

    it('offers a release that is newer in storage than the latest database row', async () => {
      rowFor('20261222041033');
      (HashHelper.convertSHA256HashToUUID as jest.Mock).mockReturnValue('id-b');

      await request({ 'expo-current-update-id': 'id-a' });

      expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).not.toHaveBeenCalled();
      expect(sent()).toHaveLength(1);
      expect(JSON.parse(sent()[0][1]).id).toBe('id-b');
    });

    it.each([
      ['the same as', '20261222051033'],
      ['newer than', '20261222061033'],
    ])('answers noUpdateAvailable when the row is %s storage', async (_name, stamp) => {
      rowFor(stamp);

      await request({ 'expo-current-update-id': 'id-a' });

      expect(UpdateHelper.createNoUpdateAvailableDirectiveAsync).toHaveBeenCalled();
      expect(ZipHelper.getZipFromStorage).not.toHaveBeenCalled();
      expect(sent()).toHaveLength(0);
    });

    it('serves the update to a client when the release row has no update id', async () => {
      (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
        getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue({ updateId: null }),
        getReleaseByPath: jest.fn().mockResolvedValue(null),
      });

      await request();

      expect(sent()).toHaveLength(1);
    });
  });

  it('serves a protocol 0 client that already runs the latest release', async () => {
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
      getLatestReleaseRecordForRuntimeVersion: jest.fn().mockResolvedValue({ updateId: 'same-id' }),
    });
    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockRejectedValue(
      new Error('reached the bundle lookup')
    );

    const { req, res } = createMocks({
      method: 'GET',
      headers: {
        'expo-platform': 'ios',
        'expo-runtime-version': '1.0.0',
        'expo-current-update-id': 'same-id',
      },
    });
    await manifestEndpoint(req, res);

    // Protocol 0 has no noUpdateAvailable directive, so it goes on to the normal update path.
    expect(JSON.parse(res._getData())).toEqual({ error: 'reached the bundle lookup' });
  });

  it('should return 500 when the database fails', async () => {
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
      getLatestReleaseRecordForRuntimeVersion: jest
        .fn()
        .mockRejectedValue(new Error('connection refused')),
    });

    const { req, res } = createMocks({
      method: 'GET',
      headers: { 'expo-platform': 'ios', 'expo-runtime-version': '1.0.0' },
    });
    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(500);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Database unavailable.' });
  });

  describe('database deadline', () => {
    const request = () =>
      createMocks({
        method: 'GET',
        headers: {
          'expo-platform': 'ios',
          'expo-runtime-version': '1.0.0',
          'expo-protocol-version': '1',
          'expo-current-update-id': 'test-update-id',
        },
      });
    // setImmediate and nextTick are faked too, so only microtasks can be flushed.
    const flush = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    const useDatabaseRead = (read: () => Promise<unknown>) =>
      (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
        getLatestReleaseRecordForRuntimeVersion: read,
      });

    beforeEach(() => {
      jest.useFakeTimers('modern');
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('answers 500 at 2000 ms when the read never settles', async () => {
      useDatabaseRead(() => new Promise(() => {}));
      const { req, res } = request();
      const done = manifestEndpoint(req, res);

      jest.advanceTimersByTime(1999);
      await flush();
      expect(res._isEndCalled()).toBe(false);

      jest.advanceTimersByTime(1);
      await flush();
      expect(res._isEndCalled()).toBe(true);
      expect(res._getStatusCode()).toBe(500);
      expect(JSON.parse(res._getData())).toEqual({ error: 'Database unavailable.' });
      await done;
    });

    it('answers normally when the read settles at 1999 ms', async () => {
      useDatabaseRead(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ path: 'path/to/update.zip', updateId: 'test-update-id' }),
              1999
            )
          )
      );
      (
        UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock
      ).mockResolvedValue('path/to/update');
      (UpdateHelper.createNoUpdateAvailableDirectiveAsync as jest.Mock).mockResolvedValue({
        type: 'noUpdateAvailable',
      });
      (FormData as unknown as jest.Mock).mockImplementation(() => ({
        append: jest.fn(),
        getBoundary: () => 'boundary',
        getBuffer: () => Buffer.from('mock-form-data'),
      }));

      const { req, res } = request();
      const done = manifestEndpoint(req, res);
      jest.advanceTimersByTime(1999);
      await done;

      expect(res._getStatusCode()).toBe(200);
    });
  });

  it.each([
    ['header', { headers: { 'expo-platform': 'ios', 'expo-runtime-version': '../x' } }],
    ['query', { query: { platform: 'ios', 'runtime-version': '../x' } }],
  ] as const)('rejects an unsafe runtimeVersion in the %s', async (_name, request) => {
    const { req, res } = createMocks({ method: 'GET', ...(request as object) });
    await manifestEndpoint(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Invalid runtimeVersion.' });
    expect(DatabaseFactory.getDatabase).not.toHaveBeenCalled();
    expect(UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync).not.toHaveBeenCalled();
    expect(ZipHelper.getZipFromStorage).not.toHaveBeenCalled();
  });
});

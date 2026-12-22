import { NoUpdateAvailableError, UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';

jest.mock('../apiUtils/storage/StorageFactory');

const latest = (runtimeVersion = '2.9.1') =>
  UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync(runtimeVersion);

describe('UpdateHelper latest release lookup', () => {
  const storage = { listFiles: jest.fn(), fileExists: jest.fn() };

  beforeEach(() => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date('2026-12-22T06:10:33Z'));
    UpdateHelper.resetCachesForTest();
    storage.listFiles
      .mockReset()
      .mockResolvedValue([{ name: '20261222051033.zip' }, { name: '20261222061033.zip' }]);
    storage.fileExists.mockReset().mockResolvedValue(true);
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(storage);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the newest zip without its extension and never calls fileExists', async () => {
    await expect(latest()).resolves.toBe('updates/2.9.1/20261222061033');
    expect(storage.listFiles).toHaveBeenCalledWith('updates/2.9.1');
    expect(storage.fileExists).not.toHaveBeenCalled();
  });

  it('ignores a zip that is not named after a stamp', async () => {
    storage.listFiles.mockResolvedValue([{ name: 'backup.zip' }, { name: '20261222051033.zip' }]);
    await expect(latest()).resolves.toBe('updates/2.9.1/20261222051033');

    storage.listFiles.mockResolvedValue([{ name: 'backup.zip' }]);
    await expect(latest('2.9.2')).rejects.toThrow(NoUpdateAvailableError);
  });

  it('remembers for 10 seconds that there is no zip', async () => {
    storage.listFiles.mockResolvedValue([]);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    jest.advanceTimersByTime(9999);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    expect(storage.listFiles).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });

  it('forgets a cached miss on invalidateLatest', async () => {
    storage.listFiles.mockResolvedValueOnce([]);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    UpdateHelper.invalidateLatest('2.9.1');
    await expect(latest()).resolves.toBe('updates/2.9.1/20261222061033');
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });

  it('keeps at most 200 runtimes, dropping the oldest first', async () => {
    storage.listFiles.mockResolvedValue([]);
    for (let i = 0; i <= 200; i++) {
      await expect(latest(`1.0.${i}`)).rejects.toThrow(NoUpdateAvailableError);
    }

    storage.listFiles.mockClear();
    await expect(latest('1.0.200')).rejects.toThrow(NoUpdateAvailableError);
    await expect(latest('1.0.1')).rejects.toThrow(NoUpdateAvailableError);
    expect(storage.listFiles).not.toHaveBeenCalled();
    await expect(latest('1.0.0')).rejects.toThrow(NoUpdateAvailableError);
    expect(storage.listFiles).toHaveBeenCalledTimes(1);
  });

  it('remembers the result for 10 seconds', async () => {
    await latest();
    jest.advanceTimersByTime(9999);
    await latest();
    expect(storage.listFiles).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await latest();
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });

  it('looks again after invalidateLatest', async () => {
    await latest();
    UpdateHelper.invalidateLatest('2.9.1');
    await latest();
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });
});

describe('UpdateHelper asset metadata', () => {
  const host = process.env.HOST;

  afterEach(() => {
    process.env.HOST = host;
    jest.restoreAllMocks();
  });

  it('pins the asset url to the release of the bundle path', async () => {
    process.env.HOST = 'https://ota.example.com';
    jest.spyOn(ZipHelper, 'getZipFromStorage').mockResolvedValue({} as never);
    jest.spyOn(ZipHelper, 'getFileFromZip').mockResolvedValue(Buffer.from('asset'));

    const { url } = await UpdateHelper.getAssetMetadataAsync({
      updateBundlePath: 'updates/2.9.1/20261222051033',
      filePath: 'assets/abc',
      ext: 'png',
      isLaunchAsset: false,
      runtimeVersion: '2.9.1',
      platform: 'ios',
    });

    expect(url).toBe(
      'https://ota.example.com/api/assets?asset=assets/abc&runtimeVersion=2.9.1&platform=ios&release=20261222051033'
    );
  });
});

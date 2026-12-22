import { NoUpdateAvailableError, UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';

jest.mock('../apiUtils/storage/StorageFactory');

const latest = () => UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync('2.9.1');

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

  it('throws NoUpdateAvailableError when there is no zip, and looks again next time', async () => {
    storage.listFiles.mockResolvedValue([]);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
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

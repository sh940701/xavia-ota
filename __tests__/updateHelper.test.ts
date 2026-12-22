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

describe('UpdateHelper latest release when storage is slow or failing', () => {
  const storage = { listFiles: jest.fn() };
  const A = 'updates/2.9.1/20261222051033';
  const B = 'updates/2.9.1/20261222061033';
  const zipA = [{ name: '20261222051033.zip' }];
  const zipB = [...zipA, { name: '20261222061033.zip' }];
  const hang = () => new Promise<never>(() => {});

  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const track = (promise: Promise<string>) => {
    const result: { value?: string; error?: Error } = {};
    promise.then(
      (value) => (result.value = value),
      (error) => (result.error = error)
    );
    return result;
  };
  const after = async (ms: number) => {
    jest.advanceTimersByTime(ms);
    await flush();
  };
  /** Resolves A, then lets the 10 s cache expire. */
  const knowA = async () => {
    storage.listFiles.mockResolvedValueOnce(zipA);
    await latest();
    jest.advanceTimersByTime(10001);
  };

  beforeEach(() => {
    jest.useFakeTimers('modern');
    UpdateHelper.resetCachesForTest();
    storage.listFiles.mockReset();
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(storage);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('serves the stale release when the refresh fails, and tries again next time', async () => {
    await knowA();
    storage.listFiles.mockRejectedValue(new Error('503'));

    await expect(latest()).resolves.toBe(A);
    await expect(latest()).resolves.toBe(A);
    expect(storage.listFiles).toHaveBeenCalledTimes(3);
  });

  it('serves a remembered miss when the refresh fails', async () => {
    storage.listFiles.mockResolvedValueOnce([]).mockRejectedValue(new Error('503'));
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
    jest.advanceTimersByTime(10001);
    await expect(latest()).rejects.toThrow(NoUpdateAvailableError);
  });

  it('serves the stale release at 2000 ms when the refresh hangs', async () => {
    await knowA();
    storage.listFiles.mockImplementation(hang);

    const result = track(latest());
    await after(1999);
    expect(result).toEqual({});
    await after(1);
    expect(result).toEqual({ value: A });
  });

  it('fails at 2000 ms when the listing hangs and nothing is known', async () => {
    storage.listFiles.mockImplementation(hang);

    const result = track(latest());
    await after(1999);
    expect(result).toEqual({});
    await after(1);
    expect(result.error?.message).toBe('Storage listing timed out after 2000 ms');
    expect(result.error).not.toBeInstanceOf(NoUpdateAvailableError);
  });

  it('lists once for concurrent requests, and keeps the late result', async () => {
    await knowA();
    let finish: (files: typeof zipB) => void = () => {};
    storage.listFiles.mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    const first = track(latest());
    const second = track(latest());
    await after(2000);
    expect([first.value, second.value]).toEqual([A, A]);
    expect(storage.listFiles).toHaveBeenCalledTimes(2);

    finish(zipB);
    await flush();
    await expect(latest()).resolves.toBe(B);
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });

  it('survives a listing that fails after its deadline, and lists again', async () => {
    let fail: (error: Error) => void = () => {};
    storage.listFiles.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject))
    );
    const result = track(latest());
    await after(2000);
    expect(result.error).toBeDefined();

    fail(new Error('late'));
    await flush();
    storage.listFiles.mockResolvedValue(zipA);
    await expect(latest()).resolves.toBe(A);
  });

  it('never answers the previous release after invalidateLatest', async () => {
    await knowA();
    UpdateHelper.invalidateLatest('2.9.1');
    storage.listFiles.mockImplementation(hang);

    const result = track(latest());
    await after(2000);
    expect(result.value).toBeUndefined();
    expect(result.error).toBeDefined();
  });

  it('drops a listing that started before invalidateLatest', async () => {
    await knowA();
    let finishOld: (files: typeof zipA) => void = () => {};
    storage.listFiles.mockImplementationOnce(
      () => new Promise((resolve) => (finishOld = resolve))
    );
    track(latest());

    UpdateHelper.invalidateLatest('2.9.1');
    storage.listFiles.mockImplementation(hang);
    const afterUpload = track(latest());
    finishOld(zipA);
    await after(2000);
    expect(afterUpload.value).toBeUndefined();
    expect(afterUpload.error).toBeDefined();

    const later = track(latest());
    await after(2000);
    expect(later.value).toBeUndefined();
  });

  it('starts a new listing once one is 2 s old, and ignores the old one finishing late', async () => {
    await knowA();
    let finishOld: (files: typeof zipA) => void = () => {};
    storage.listFiles.mockImplementationOnce(
      () => new Promise((resolve) => (finishOld = resolve))
    );
    const first = track(latest());
    await after(2000);
    expect(first.value).toBe(A);

    storage.listFiles.mockResolvedValueOnce(zipB);
    await expect(latest()).resolves.toBe(B);

    finishOld(zipA);
    await flush();
    await expect(latest()).resolves.toBe(B);
    expect(storage.listFiles).toHaveBeenCalledTimes(3);
  });

  it('keeps the result of a slow listing that nothing has replaced', async () => {
    await knowA();
    let finish: (files: typeof zipB) => void = () => {};
    storage.listFiles.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    track(latest());
    await after(5000);

    finish(zipB);
    await flush();
    await expect(latest()).resolves.toBe(B);
    expect(storage.listFiles).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an old release known', true],
    ['nothing known', false],
  ])('still answers when every listing takes 3 s, with %s', async (_name, known) => {
    if (known) await knowA();
    storage.listFiles.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(zipB), 3000))
    );

    const results: ReturnType<typeof track>[] = [];
    for (let second = 0; second < 120; second++) {
      results.push(track(latest()));
      await after(1000);
    }

    expect(results.filter((result) => result.value === B).length).toBeGreaterThanOrEqual(110);
  });

  it('keeps sharing the newer listing when an older one settles', async () => {
    await knowA();
    let finishOld: (files: typeof zipA) => void = () => {};
    storage.listFiles.mockImplementationOnce(
      () => new Promise((resolve) => (finishOld = resolve))
    );
    track(latest());
    await after(2000);

    storage.listFiles.mockImplementation(hang);
    track(latest());
    finishOld(zipA);
    await flush();
    track(latest());
    expect(storage.listFiles).toHaveBeenCalledTimes(3);
  });

  it('evicts a refreshed runtime after the ones listed before its refresh', async () => {
    storage.listFiles.mockResolvedValue(zipA);
    await latest('1.0.0');
    await latest('1.0.1');
    jest.advanceTimersByTime(10001);
    await latest('1.0.0');
    for (let i = 2; i <= 200; i++) await latest(`1.0.${i}`);

    storage.listFiles.mockRejectedValue(new Error('503'));
    jest.advanceTimersByTime(10001);
    await expect(latest('1.0.0')).resolves.toBe('updates/1.0.0/20261222051033');
    await expect(latest('1.0.1')).rejects.toThrow('503');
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

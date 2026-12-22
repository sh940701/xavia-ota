import AdmZip from 'adm-zip';

import { FileNotFoundInZipError, ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';

jest.mock('../apiUtils/storage/StorageFactory');

describe('ZipHelper', () => {
  const downloadFile = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    ZipHelper.resetCacheForTest();
    (StorageFactory.getStorage as jest.Mock).mockReturnValue({ downloadFile });
    downloadFile.mockResolvedValue(new AdmZip().toBuffer());
  });

  afterEach(() => {
    delete process.env.ZIP_CACHE_MAX;
    jest.useRealTimers();
  });

  describe('getZipFromStorage', () => {
    const downloaded = () => downloadFile.mock.calls.map(([path]) => path);

    it('downloads a release once, however long ago it was read', async () => {
      jest.useFakeTimers();
      await ZipHelper.getZipFromStorage('a');
      await ZipHelper.getZipFromStorage('a');
      jest.advanceTimersByTime(6 * 60 * 1000);
      await ZipHelper.getZipFromStorage('a');

      expect(downloaded()).toEqual(['a.zip']);
    });

    it('downloads the oldest release again after ZIP_CACHE_MAX newer ones', async () => {
      process.env.ZIP_CACHE_MAX = '3';
      for (const path of ['a', 'b', 'c', 'd', 'a']) {
        await ZipHelper.getZipFromStorage(path);
      }

      expect(downloaded()).toEqual(['a.zip', 'b.zip', 'c.zip', 'd.zip', 'a.zip']);
    });

    it.each(['-1', '0', 'many'])('falls back to the default size for %p', async (max) => {
      process.env.ZIP_CACHE_MAX = max;
      await ZipHelper.getZipFromStorage('a');
      await ZipHelper.getZipFromStorage('a');

      expect(downloaded()).toEqual(['a.zip']);
    });

    it('keeps only the ZIP_CACHE_MAX most recently used releases', async () => {
      process.env.ZIP_CACHE_MAX = '3';
      for (const path of ['a', 'b', 'c', 'a', 'd']) {
        await ZipHelper.getZipFromStorage(path);
      }
      await ZipHelper.getZipFromStorage('a');
      await ZipHelper.getZipFromStorage('b');

      expect(downloaded()).toEqual(['a.zip', 'b.zip', 'c.zip', 'd.zip', 'b.zip']);
    });

    it('shares one download between concurrent requests', async () => {
      await Promise.all([ZipHelper.getZipFromStorage('a'), ZipHelper.getZipFromStorage('a')]);

      expect(downloaded()).toEqual(['a.zip']);
    });

    it('keeps the good releases when requests for missing ones fail', async () => {
      process.env.ZIP_CACHE_MAX = '2';
      await ZipHelper.getZipFromStorage('a');
      await ZipHelper.getZipFromStorage('b');

      downloadFile.mockRejectedValue(new Error('not found'));
      for (const path of ['x', 'y']) {
        await expect(ZipHelper.getZipFromStorage(path)).rejects.toThrow('not found');
      }
      await ZipHelper.getZipFromStorage('a');
      await ZipHelper.getZipFromStorage('b');

      expect(downloaded()).toEqual(['a.zip', 'b.zip', 'x.zip', 'y.zip']);
    });

    it('does not remember a failed download', async () => {
      downloadFile.mockRejectedValueOnce(new Error('storage down'));

      await expect(ZipHelper.getZipFromStorage('a')).rejects.toThrow('storage down');
      await ZipHelper.getZipFromStorage('a');

      expect(downloaded()).toEqual(['a.zip', 'a.zip']);
    });
  });

  describe('getFileFromZip', () => {
    it('throws FileNotFoundInZipError for an entry that is not in the zip', async () => {
      await expect(ZipHelper.getFileFromZip(new AdmZip(), 'missing')).rejects.toBeInstanceOf(
        FileNotFoundInZipError
      );
    });
  });
});

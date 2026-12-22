import AdmZip from 'adm-zip';

import { LruCache, releaseCacheSize } from './LruCache';
import { StorageFactory } from '../storage/StorageFactory';

export class FileNotFoundInZipError extends Error {}

export class ZipHelper {
  // A release zip never changes, so there is no TTL.
  private static zipCache = new LruCache<AdmZip>(releaseCacheSize);

  static resetCacheForTest(): void {
    this.zipCache.clear();
  }

  static getZipFromStorage(updateBundlePath: string): Promise<AdmZip> {
    return this.zipCache.getOrLoad(updateBundlePath, async () => {
      const storage = StorageFactory.getStorage();
      return new AdmZip(await storage.downloadFile(`${updateBundlePath}.zip`));
    });
  }

  static async getFileFromZip(zip: AdmZip, filePath: string): Promise<Buffer> {
    const entries = zip.getEntries();
    const entry = entries.find((entry) => entry.entryName === filePath);
    if (!entry) throw new FileNotFoundInZipError(`File not found in zip: ${filePath}`);
    return entry.getData();
  }
}

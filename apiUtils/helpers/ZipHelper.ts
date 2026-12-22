import AdmZip from 'adm-zip';

import { LruCache, releaseCacheSize } from './LruCache';
import { StorageFactory } from '../storage/StorageFactory';

export class FileNotFoundInZipError extends Error {}

export class ZipHelper {
  // A release zip never changes, so there is no TTL. The promise is kept so that
  // concurrent requests share one download.
  private static zipCache = new LruCache<Promise<AdmZip>>(releaseCacheSize);

  static resetCacheForTest(): void {
    this.zipCache.clear();
  }

  static async getZipFromStorage(updateBundlePath: string): Promise<AdmZip> {
    let zip = this.zipCache.get(updateBundlePath);
    if (!zip) {
      zip = StorageFactory.getStorage()
        .downloadFile(`${updateBundlePath}.zip`)
        .then((buffer) => new AdmZip(buffer));
      this.zipCache.set(updateBundlePath, zip);
      zip.catch(() => this.zipCache.delete(updateBundlePath));
    }
    return zip;
  }

  static async getFileFromZip(zip: AdmZip, filePath: string): Promise<Buffer> {
    const entries = zip.getEntries();
    const entry = entries.find((entry) => entry.entryName === filePath);
    if (!entry) throw new FileNotFoundInZipError(`File not found in zip: ${filePath}`);
    return entry.getData();
  }
}

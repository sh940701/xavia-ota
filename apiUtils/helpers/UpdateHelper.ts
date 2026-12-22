import mime from 'mime';

import { getLogger } from '../logger';
import { HashHelper } from './HashHelper';
import { ReleaseHelper } from './ReleaseHelper';
import { DEADLINE_MS, withDeadline } from './withDeadline';
import { ZipHelper } from './ZipHelper';
import { StorageFactory } from '../storage/StorageFactory';

export class NoUpdateAvailableError extends Error {}
export type GetAssetMetadataArg =
  | {
      updateBundlePath: string;
      filePath: string;
      ext: null;
      isLaunchAsset: true;
      runtimeVersion: string;
      platform: string;
    }
  | {
      updateBundlePath: string;
      filePath: string;
      ext: string;
      isLaunchAsset: false;
      runtimeVersion: string;
      platform: string;
    };

const LATEST_TTL_MS = 10000;
// runtimeVersion comes from the client, so the cache must not grow without limit.
const LATEST_MAX_ENTRIES = 200;

export class UpdateHelper {
  // An entry older than the TTL is kept: it answers when storage is slow or failing.
  // `at` is when the entry was written, `listedAt` when its listing started.
  private static latestCache = new Map<
    string,
    { path: string | null; at: number; listedAt: number }
  >();
  // Raised by every upload and rollback. A listing started before one may not write afterwards.
  private static invalidations = 0;
  // The newest listing per runtime, while it runs, so that requests can share it.
  private static listings = new Map<
    string,
    { promise: Promise<string | null>; startedAt: number }
  >();

  static invalidateLatest(runtimeVersion: string): void {
    this.invalidations++;
    this.latestCache.delete(runtimeVersion);
    // A listing already running may predate the new release; it must not be joined.
    this.listings.delete(runtimeVersion);
  }

  static resetCachesForTest(): void {
    this.latestCache.clear();
    this.listings.clear();
  }

  private static rememberLatest(
    runtimeVersion: string,
    path: string | null,
    listedAt: number
  ): void {
    // Deleting first moves an updated runtime to the newest position.
    if (!this.latestCache.delete(runtimeVersion) && this.latestCache.size >= LATEST_MAX_ENTRIES) {
      this.latestCache.delete(this.latestCache.keys().next().value!);
    }
    this.latestCache.set(runtimeVersion, { path, at: Date.now(), listedAt });
  }

  private static async listLatestAsync(runtimeVersion: string): Promise<string | null> {
    const storage = StorageFactory.getStorage();
    const updatesDirectoryForRuntimeVersion = `updates/${runtimeVersion}`;

    const zipFiles = (await storage.listFiles(updatesDirectoryForRuntimeVersion))
      .filter((file) => file.name.endsWith('.zip') && ReleaseHelper.isStamp(file.name.slice(0, -4)))
      .sort((a, b) => parseInt(b.name.split('.')[0], 10) - parseInt(a.name.split('.')[0], 10));

    return zipFiles.length
      ? `${updatesDirectoryForRuntimeVersion}/${zipFiles[0].name.replace('.zip', '')}`
      : null;
  }

  /**
   * Shares a running listing while it is younger than the deadline. An older one may be stuck, so a
   * new one is started beside it. Any of them may write its result, so listings that are all slower
   * than the deadline still reach the cache, but never over the result of a later-started one.
   */
  private static refreshLatest(runtimeVersion: string): Promise<string | null> {
    const running = this.listings.get(runtimeVersion);
    if (running && Date.now() - running.startedAt < DEADLINE_MS) return running.promise;

    const startedAt = Date.now();
    const { invalidations } = this;
    const isNewest = () => this.listings.get(runtimeVersion)?.promise === promise;
    const promise: Promise<string | null> = this.listLatestAsync(runtimeVersion)
      .then((path) => {
        const cached = this.latestCache.get(runtimeVersion);
        if (invalidations === this.invalidations && !(cached && cached.listedAt > startedAt)) {
          this.rememberLatest(runtimeVersion, path, startedAt);
        }
        return path;
      })
      .finally(() => {
        if (isNewest()) this.listings.delete(runtimeVersion);
      });
    this.listings.set(runtimeVersion, { promise, startedAt });
    return promise;
  }

  static async getLatestUpdateBundlePathForRuntimeVersionAsync(
    runtimeVersion: string
  ): Promise<string> {
    const cached = this.latestCache.get(runtimeVersion);
    let path: string | null;
    if (cached && Date.now() - cached.at < LATEST_TTL_MS) {
      path = cached.path;
    } else {
      try {
        path = await withDeadline(
          this.refreshLatest(runtimeVersion),
          DEADLINE_MS,
          'Storage listing'
        );
      } catch (error) {
        // Read again: an upload or rollback during the wait removes the stale entry.
        const stale = this.latestCache.get(runtimeVersion);
        if (!stale) throw error;
        getLogger('updateHelper').error(error);
        path = stale.path;
      }
    }

    if (path === null) {
      throw new NoUpdateAvailableError();
    }
    return path;
  }

  static async getAssetMetadataAsync(arg: GetAssetMetadataArg) {
    const zip = await ZipHelper.getZipFromStorage(arg.updateBundlePath);
    const asset = await ZipHelper.getFileFromZip(zip, arg.filePath);

    const assetHash = HashHelper.getBase64URLEncoding(
      HashHelper.createHash(asset, 'sha256', 'base64')
    );
    const key = HashHelper.createHash(asset, 'md5', 'hex');
    const keyExtensionSuffix = arg.isLaunchAsset ? 'bundle' : arg.ext;
    const contentType = arg.isLaunchAsset ? 'application/javascript' : mime.getType(arg.ext);

    const release = ReleaseHelper.stampFromBundlePath(arg.updateBundlePath);

    return {
      hash: assetHash,
      key,
      fileExtension: `.${keyExtensionSuffix}`,
      contentType,
      url: `${process.env.HOST}/api/assets?asset=${arg.filePath}&runtimeVersion=${arg.runtimeVersion}&platform=${arg.platform}&release=${release}`,
    };
  }

  static async getMetadataAsync({
    updateBundlePath,
    runtimeVersion,
  }: {
    updateBundlePath: string;
    runtimeVersion: string;
  }) {
    try {
      const zip = await ZipHelper.getZipFromStorage(updateBundlePath);
      const metadataBuffer = await ZipHelper.getFileFromZip(zip, 'metadata.json');
      const metadataJson = JSON.parse(metadataBuffer.toString('utf-8'));

      const stamp = ReleaseHelper.stampFromBundlePath(updateBundlePath);

      return {
        metadataJson,
        createdAt: ReleaseHelper.createdAtFromStamp(stamp),
        id: ReleaseHelper.updateHash(metadataBuffer, stamp),
      };
    } catch (error) {
      throw new Error(`No metadata found with runtime version: ${runtimeVersion}. Error: ${error}`);
    }
  }

  static async createRollBackDirectiveAsync(updateBundlePath: string) {
    try {
      const zip = await ZipHelper.getZipFromStorage(updateBundlePath);
      const hasRollback = zip.getEntry('rollback') !== null;

      if (hasRollback) {
        return {
          type: 'rollBackToEmbedded',
          parameters: {
            commitTime: new Date().toISOString(),
          },
        };
      }
      throw new Error('No rollback file found');
    } catch (error) {
      throw new Error(`No rollback found. Error: ${error}`);
    }
  }

  static async createNoUpdateAvailableDirectiveAsync() {
    return {
      type: 'noUpdateAvailable',
    };
  }
}

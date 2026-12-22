import mime from 'mime';

import { HashHelper } from './HashHelper';
import { ReleaseHelper } from './ReleaseHelper';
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
  private static latestCache = new Map<string, { path: string | null; at: number }>();

  static invalidateLatest(runtimeVersion: string): void {
    this.latestCache.delete(runtimeVersion);
  }

  static resetCachesForTest(): void {
    this.latestCache.clear();
  }

  private static rememberLatest(runtimeVersion: string, path: string | null): void {
    if (!this.latestCache.has(runtimeVersion) && this.latestCache.size >= LATEST_MAX_ENTRIES) {
      this.latestCache.delete(this.latestCache.keys().next().value!);
    }
    this.latestCache.set(runtimeVersion, { path, at: Date.now() });
  }

  static async getLatestUpdateBundlePathForRuntimeVersionAsync(
    runtimeVersion: string
  ): Promise<string> {
    const cached = this.latestCache.get(runtimeVersion);
    if (cached && Date.now() - cached.at < LATEST_TTL_MS) {
      if (cached.path === null) {
        throw new NoUpdateAvailableError();
      }
      return cached.path;
    }

    const storage = StorageFactory.getStorage();
    const updatesDirectoryForRuntimeVersion = `updates/${runtimeVersion}`;

    const zipFiles = (await storage.listFiles(updatesDirectoryForRuntimeVersion))
      .filter((file) => file.name.endsWith('.zip') && ReleaseHelper.isStamp(file.name.slice(0, -4)))
      .sort((a, b) => parseInt(b.name.split('.')[0], 10) - parseInt(a.name.split('.')[0], 10));

    if (!zipFiles.length) {
      this.rememberLatest(runtimeVersion, null);
      throw new NoUpdateAvailableError();
    }

    const path = `${updatesDirectoryForRuntimeVersion}/${zipFiles[0].name.replace('.zip', '')}`;
    this.rememberLatest(runtimeVersion, path);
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

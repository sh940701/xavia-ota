import { promisify } from 'util';
import zlib from 'zlib';

import AdmZip from 'adm-zip';
import mime from 'mime';
import { NextApiRequest, NextApiResponse } from 'next';
import nullthrows from 'nullthrows';

import { LruCache, releaseCacheSize } from '../../apiUtils/helpers/LruCache';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../../apiUtils/helpers/UpdateHelper';
import { FileNotFoundInZipError, ZipHelper } from '../../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../../apiUtils/storage/StorageFactory';

// Only launch bundles are compressed ahead: they are large and every device asks for one.
const gzipCache = new LruCache<Buffer>(() => releaseCacheSize() * 2);

export function resetAssetCacheForTest(): void {
  gzipCache.clear();
}

// "gzip", unless the client gives it a quality of zero.
const ACCEPTS_GZIP = /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i;

// Launch bundles are several MB, past Next's 4 MB response warning.
export const config = { api: { responseLimit: false } };

export default async function assetsEndpoint(req: NextApiRequest, res: NextApiResponse) {
  const { asset: assetPath, runtimeVersion, platform, release } = req.query;

  if (!assetPath || typeof assetPath !== 'string') {
    res.statusCode = 400;
    res.json({ error: 'No asset path provided.' });
    return;
  }

  if (platform !== 'ios' && platform !== 'android') {
    res.statusCode = 400;
    res.json({ error: 'No platform provided. Expected "ios" or "android".' });
    return;
  }

  if (!runtimeVersion || typeof runtimeVersion !== 'string') {
    res.statusCode = 400;
    res.json({ error: 'No runtimeVersion provided.' });
    return;
  }

  if (!ReleaseHelper.isRuntimeVersion(runtimeVersion)) {
    res.statusCode = 400;
    res.json({ error: 'Invalid runtimeVersion.' });
    return;
  }

  // Manifests issued before release pinning have no `release`; they get the latest zip.
  if (release !== undefined && (typeof release !== 'string' || !ReleaseHelper.isStamp(release))) {
    res.statusCode = 400;
    res.json({ error: 'Invalid release.' });
    return;
  }

  const assetNotFound = () => {
    res.statusCode = 404;
    res.json({ error: 'Asset not found.' });
  };

  try {
    const updateBundlePath = release
      ? `updates/${runtimeVersion}/${release}`
      : await UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync(runtimeVersion);

    let zip: AdmZip;
    try {
      zip = await ZipHelper.getZipFromStorage(updateBundlePath);
    } catch (error) {
      // Only a release that is really gone is a 404; a storage failure stays a 500.
      const storage = StorageFactory.getStorage();
      if (release && !(await storage.fileExists(`${updateBundlePath}.zip`))) {
        return assetNotFound();
      }
      throw error;
    }

    const { metadataJson } = await UpdateHelper.getMetadataAsync({
      updateBundlePath,
      runtimeVersion: runtimeVersion as string,
    });

    // A release may carry one platform only, and only the files it lists may be served.
    const platformMetadata = metadataJson.fileMetadata[platform];
    const assetMetadata = platformMetadata?.assets.find((asset: any) => asset.path === assetPath);
    const isLaunchAsset = platformMetadata?.bundle === assetPath;
    if (!isLaunchAsset && !assetMetadata) {
      return assetNotFound();
    }

    const compress =
      isLaunchAsset && ACCEPTS_GZIP.test(String(req.headers['accept-encoding'] ?? ''));
    const read = () => ZipHelper.getFileFromZip(zip, assetPath);

    let asset: Buffer;
    try {
      asset = compress
        ? await gzipCache.getOrLoad(`${updateBundlePath}\n${assetPath}`, async () =>
            promisify(zlib.gzip)(await read())
          )
        : await read();
    } catch (error) {
      if (error instanceof FileNotFoundInZipError) {
        return assetNotFound();
      }
      throw error;
    }

    res.statusCode = 200;
    res.setHeader(
      'content-type',
      isLaunchAsset ? 'application/javascript' : nullthrows(mime.getType(assetMetadata.ext))
    );
    if (isLaunchAsset) {
      // Both variants share one URL, so caches must key on the request's encoding.
      res.setHeader('vary', 'Accept-Encoding');
    }
    if (compress) {
      res.setHeader('content-encoding', 'gzip');
    }
    if (release) {
      // A release zip never changes, so a pinned URL can be cached forever.
      res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    }
    res.end(asset);
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.json({ error });
  }
}

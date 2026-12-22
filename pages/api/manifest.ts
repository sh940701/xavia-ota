import FormData from 'form-data';

import { NextApiRequest, NextApiResponse } from 'next';
import { serializeDictionary } from 'structured-headers';

import { ConfigHelper } from '../../apiUtils/helpers/ConfigHelper';
import { DictionaryHelper } from '../../apiUtils/helpers/DictionaryHelper';
import { HashHelper } from '../../apiUtils/helpers/HashHelper';
import { LruCache, releaseCacheSize } from '../../apiUtils/helpers/LruCache';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper, NoUpdateAvailableError } from '../../apiUtils/helpers/UpdateHelper';
import { DEADLINE_MS, withDeadline } from '../../apiUtils/helpers/withDeadline';
import { ZipHelper } from '../../apiUtils/helpers/ZipHelper';
import { getLogger } from '../../apiUtils/logger';
import { DatabaseFactory } from '../../apiUtils/database/DatabaseFactory';
import moment from 'moment';

const logger = getLogger('manifest');

interface CachedManifest {
  manifest: { id: string };
  manifestString: string;
  // Filled in by the first request that asks for a signature.
  signature: string | null;
  assetRequestHeaders: { [key: string]: object };
}

// Everything in a manifest comes from the release zip and the platform. Two per release.
const manifestCache = new LruCache<CachedManifest>(() => releaseCacheSize() * 2);

export function resetManifestCacheForTest(): void {
  manifestCache.clear();
}

export default async function manifestEndpoint(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.json({ error: 'Expected GET.' });
    return;
  }

  logger.info('A client requested a release', {
    runtimeVersion: req.headers['expo-runtime-version'],
    platform: req.headers['expo-platform'],
    protocolVersion: req.headers['expo-protocol-version'],
    apiVersion: req.headers['expo-api-version'],
    currentUpdateId: req.headers['expo-current-update-id'],
  });

  const protocolVersionMaybeArray = req.headers['expo-protocol-version'];
  if (protocolVersionMaybeArray && Array.isArray(protocolVersionMaybeArray)) {
    res.statusCode = 400;
    res.json({
      error: 'Unsupported protocol version. Expected either 0 or 1.',
    });
    return;
  }

  const protocolVersion = parseInt(protocolVersionMaybeArray ?? '0', 10);

  const platform = req.headers['expo-platform'] ?? req.query['platform'];
  if (platform !== 'ios' && platform !== 'android') {
    res.statusCode = 400;
    res.json({
      error: 'Unsupported platform. Expected either ios or android.',
    });
    return;
  }

  const runtimeVersion = req.headers['expo-runtime-version'] ?? req.query['runtime-version'];
  if (!runtimeVersion || typeof runtimeVersion !== 'string') {
    res.statusCode = 400;
    res.json({
      error: 'No runtimeVersion provided.',
    });
    return;
  }

  if (!ReleaseHelper.isRuntimeVersion(runtimeVersion)) {
    res.statusCode = 400;
    res.json({ error: 'Invalid runtimeVersion.' });
    return;
  }

  let releaseRecord;
  try {
    // The pool's own timeouts are longer, because the dashboard's queries share them.
    releaseRecord = await withDeadline(
      DatabaseFactory.getDatabase().getLatestReleaseRecordForRuntimeVersion(runtimeVersion),
      DEADLINE_MS,
      'Release lookup'
    );
  } catch (error) {
    logger.error(error);
    res.statusCode = 500;
    res.json({ error: 'Database unavailable.' });
    return;
  }

  let updateBundlePath: string;
  try {
    updateBundlePath = await UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync(
      runtimeVersion
    );
  } catch (error: any) {
    if (error instanceof NoUpdateAvailableError) {
      logger.info('No update available for runtime version', { runtimeVersion });
      await putNoUpdateAvailableInResponseAsync(req, res, protocolVersion);
      return;
    }

    res.statusCode = 404;
    res.json({
      error: error.message,
    });
    return;
  }

  // The row's order is not the publish order (failed insert, overlapping publishes), so storage
  // wins when it holds a newer stamp. A row ahead of this process's cached lookup still counts.
  if (releaseRecord && !(`${updateBundlePath}.zip` > releaseRecord.path)) {
    const updateId = releaseRecord.updateId;

    const currentUpdateId = req.headers['expo-current-update-id'];
    if (currentUpdateId === updateId && protocolVersion === 1) {
      logger.info('User is already running the latest release. Returning NoUpdateAvailable.', {
        runtimeVersion,
      });
      await putNoUpdateAvailableInResponseAsync(req, res, protocolVersion);
      return;
    }
  }

  const updateType = await getTypeOfUpdateAsync(updateBundlePath);

  try {
    try {
      if (updateType === UpdateType.NORMAL_UPDATE) {
        logger.info('Found a normal update available.');
        await putUpdateInResponseAsync(
          req,
          res,
          updateBundlePath,
          runtimeVersion,
          platform,
          protocolVersion
        );
      } else if (updateType === UpdateType.ROLLBACK) {
        logger.info('Rollback is available.');
        await putRollBackInResponseAsync(req, res, updateBundlePath, protocolVersion);
      }
    } catch (maybeNoUpdateAvailableError) {
      if (maybeNoUpdateAvailableError instanceof NoUpdateAvailableError) {
        logger.info('psych!! User already running latest available update');
        await putNoUpdateAvailableInResponseAsync(req, res, protocolVersion);
        return;
      }
      throw maybeNoUpdateAvailableError;
    }
  } catch (error) {
    logger.error(error);
    res.statusCode = 404;
    res.json({ error });
  }
}

enum UpdateType {
  NORMAL_UPDATE,
  ROLLBACK,
}

async function getTypeOfUpdateAsync(updateBundlePath: string): Promise<UpdateType> {
  const zip = await ZipHelper.getZipFromStorage(updateBundlePath);
  const hasRollback = zip.getEntry('rollback') !== null;
  return hasRollback ? UpdateType.ROLLBACK : UpdateType.NORMAL_UPDATE;
}

async function buildManifestAsync(
  updateBundlePath: string,
  runtimeVersion: string,
  platform: string,
  id: string,
  metadata: Awaited<ReturnType<typeof UpdateHelper.getMetadataAsync>>
): Promise<CachedManifest> {
  const { metadataJson, createdAt } = metadata;
  const expoConfig = await ConfigHelper.getExpoConfigAsync({
    updateBundlePath,
    runtimeVersion,
  });
  const platformSpecificMetadata = metadataJson.fileMetadata[platform];
  const manifest = {
    id,
    createdAt,
    runtimeVersion,
    assets: await Promise.all(
      (platformSpecificMetadata.assets as any[]).map((asset: any) =>
        UpdateHelper.getAssetMetadataAsync({
          updateBundlePath,
          filePath: asset.path,
          ext: asset.ext,
          runtimeVersion,
          platform,
          isLaunchAsset: false,
        })
      )
    ),
    launchAsset: await UpdateHelper.getAssetMetadataAsync({
      updateBundlePath,
      filePath: platformSpecificMetadata.bundle,
      isLaunchAsset: true,
      runtimeVersion,
      platform,
      ext: null,
    }),
    metadata: {},
    extra: {
      expoClient: expoConfig,
    },
  };

  const assetRequestHeaders: { [key: string]: object } = {};
  [...manifest.assets, manifest.launchAsset].forEach((asset) => {
    assetRequestHeaders[asset.key] = {
      'test-header': 'test-header-value',
    };
  });

  return {
    manifest,
    manifestString: JSON.stringify(manifest),
    signature: null,
    assetRequestHeaders,
  };
}

async function putUpdateInResponseAsync(
  req: NextApiRequest,
  res: NextApiResponse,
  updateBundlePath: string,
  runtimeVersion: string,
  platform: string,
  protocolVersion: number
): Promise<void> {
  const currentUpdateId = req.headers['expo-current-update-id'];
  const cacheKey = `${updateBundlePath}\n${platform}`;
  const known = manifestCache.get(cacheKey);
  const metadata = known
    ? null
    : await UpdateHelper.getMetadataAsync({ updateBundlePath, runtimeVersion });
  const updateId = known ? known.manifest.id : HashHelper.convertSHA256HashToUUID(metadata!.id);

  // NoUpdateAvailable directive only supported on protocol version 1
  // for protocol version 0, serve most recent update as normal
  if (currentUpdateId === updateId && protocolVersion === 1) {
    logger.info('returning NoUpdateAvailable to client');
    throw new NoUpdateAvailableError();
  }

  const cached =
    known ??
    (await manifestCache.getOrLoad(cacheKey, () =>
      buildManifestAsync(updateBundlePath, runtimeVersion, platform, updateId, metadata!)
    ));

  let signature = null;
  const expectSignatureHeader = req.headers['expo-expect-signature'];
  if (expectSignatureHeader) {
    if (!cached.signature) {
      const privateKey = ConfigHelper.getPrivateKey();
      if (!privateKey) {
        res.statusCode = 400;
        res.json({
          error: 'Code signing requested but no key supplied when starting server.',
        });
        return;
      }
      const hashSignature = HashHelper.signRSASHA256(cached.manifestString, privateKey);
      const dictionary = DictionaryHelper.convertToDictionaryItemsRepresentation({
        sig: hashSignature,
        keyid: 'main',
      });
      cached.signature = serializeDictionary(dictionary);
    }
    signature = cached.signature;
  }

  const form = new FormData();
  form.append('manifest', cached.manifestString, {
    contentType: 'application/json',
    header: {
      'content-type': 'application/json; charset=utf-8',
      ...(signature ? { 'expo-signature': signature } : {}),
    },
  });
  form.append('extensions', JSON.stringify({ assetRequestHeaders: cached.assetRequestHeaders }), {
    contentType: 'application/json',
  });

  res.statusCode = 200;
  res.setHeader('expo-protocol-version', protocolVersion);
  res.setHeader('expo-sfv-version', 0);
  res.setHeader('cache-control', 'private, max-age=0');
  res.setHeader('content-type', `multipart/mixed; boundary=${form.getBoundary()}`);
  res.write(form.getBuffer());
  res.end();

  // The update is already sent, so a database failure here can only be logged.
  try {
    const database = DatabaseFactory.getDatabase();
    const release = await database.getReleaseByPath(updateBundlePath + '.zip');

    if (release) {
      logger.info(`Tracking download for release.`, { releaseId: release.id });
      await database.createTracking({
        platform,
        releaseId: release.id,
        downloadTimestamp: moment().utc().toISOString(),
      });
    }
  } catch (error) {
    logger.error(error);
  }
}

async function putRollBackInResponseAsync(
  req: NextApiRequest,
  res: NextApiResponse,
  updateBundlePath: string,
  protocolVersion: number
): Promise<void> {
  if (protocolVersion === 0) {
    logger.error('Rollbacks not supported on protocol version 0');
    throw new Error('Rollbacks not supported on protocol version 0');
  }

  const embeddedUpdateId = req.headers['expo-embedded-update-id'];
  if (!embeddedUpdateId || typeof embeddedUpdateId !== 'string') {
    logger.error('Invalid Expo-Embedded-Update-ID request header specified.');
    throw new Error('Invalid Expo-Embedded-Update-ID request header specified.');
  }

  const currentUpdateId = req.headers['expo-current-update-id'];
  if (currentUpdateId === embeddedUpdateId) {
    logger.error('Found update already exists in the client.');
    throw new NoUpdateAvailableError();
  }

  const directive = await UpdateHelper.createRollBackDirectiveAsync(updateBundlePath);

  let signature = null;
  const expectSignatureHeader = req.headers['expo-expect-signature'];
  if (expectSignatureHeader) {
    const privateKey = ConfigHelper.getPrivateKey();
    if (!privateKey) {
      res.statusCode = 400;
      res.json({
        error: 'Code signing requested but no key supplied when starting server.',
      });
      return;
    }
    const directiveString = JSON.stringify(directive);
    const hashSignature = HashHelper.signRSASHA256(directiveString, privateKey);
    const dictionary = DictionaryHelper.convertToDictionaryItemsRepresentation({
      sig: hashSignature,
      keyid: 'main',
    });
    signature = serializeDictionary(dictionary);
  }

  const form = new FormData();
  form.append('directive', JSON.stringify(directive), {
    contentType: 'application/json',
    header: {
      'content-type': 'application/json; charset=utf-8',
      ...(signature ? { 'expo-signature': signature } : {}),
    },
  });

  res.statusCode = 200;
  res.setHeader('expo-protocol-version', 1);
  res.setHeader('expo-sfv-version', 0);
  res.setHeader('cache-control', 'private, max-age=0');
  res.setHeader('content-type', `multipart/mixed; boundary=${form.getBoundary()}`);
  res.write(form.getBuffer());
  res.end();
}

async function putNoUpdateAvailableInResponseAsync(
  req: NextApiRequest,
  res: NextApiResponse,
  protocolVersion: number
): Promise<void> {
  if (protocolVersion === 0) {
    throw new Error('NoUpdateAvailable directive not available in protocol version 0');
  }

  const directive = await UpdateHelper.createNoUpdateAvailableDirectiveAsync();

  let signature = null;
  const expectSignatureHeader = req.headers['expo-expect-signature'];
  if (expectSignatureHeader) {
    const privateKey = ConfigHelper.getPrivateKey();
    if (!privateKey) {
      res.statusCode = 400;
      res.json({
        error: 'Code signing requested but no key supplied when starting server.',
      });
      return;
    }
    const directiveString = JSON.stringify(directive);
    const hashSignature = HashHelper.signRSASHA256(directiveString, privateKey);
    const dictionary = DictionaryHelper.convertToDictionaryItemsRepresentation({
      sig: hashSignature,
      keyid: 'main',
    });
    signature = serializeDictionary(dictionary);
  }

  const form = new FormData();
  form.append('directive', JSON.stringify(directive), {
    contentType: 'application/json',
    header: {
      'content-type': 'application/json; charset=utf-8',
      ...(signature ? { 'expo-signature': signature } : {}),
    },
  });

  res.statusCode = 200;
  res.setHeader('expo-protocol-version', 1);
  res.setHeader('expo-sfv-version', 0);
  res.setHeader('cache-control', 'private, max-age=0');
  res.setHeader('content-type', `multipart/mixed; boundary=${form.getBoundary()}`);
  res.write(form.getBuffer());
  res.end();
}

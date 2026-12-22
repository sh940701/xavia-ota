import moment from 'moment';
import { NextApiRequest, NextApiResponse } from 'next';

import { DatabaseFactory } from '../../apiUtils/database/DatabaseFactory';
import { requireAdminApiAuth } from '../../apiUtils/helpers/AuthHelper';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../../apiUtils/storage/StorageFactory';

export default async function rollbackHandler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!requireAdminApiAuth(req, res)) {
    return;
  }

  const { path, runtimeVersion, commitHash, commitMessage } = req.body;

  if (!path) {
    res.status(400).json({ error: 'Missing path' });
    return;
  }

  if (!runtimeVersion) {
    res.status(400).json({ error: 'Missing runtimeVersion' });
    return;
  }

  // The body is JSON, and the pattern test alone would coerce an array to a string.
  if (typeof runtimeVersion !== 'string' || !ReleaseHelper.isRuntimeVersion(runtimeVersion)) {
    res.status(400).json({ error: 'Invalid runtimeVersion' });
    return;
  }

  if (!commitHash) {
    res.status(400).json({ error: 'Missing commitHash' });
    return;
  }

  try {
    const storage = StorageFactory.getStorage();
    const sourcePath = path.replace(/\.zip$/, '');
    const sourceStamp = sourcePath.split('/').pop();

    const timestamp = moment().utc().format('YYYYMMDDHHmmss');
    const newPath = `updates/${runtimeVersion}/${timestamp}.zip`;

    // Read the source before copying, so a bad source never becomes the latest release.
    const zip = await ZipHelper.getZipFromStorage(sourcePath);
    const metadataJsonFile = await ZipHelper.getFileFromZip(zip, 'metadata.json');
    const updateId = ReleaseHelper.updateId(metadataJsonFile, timestamp);

    // Same rule as upload: a release path is written only once.
    if (await storage.fileExists(newPath)) {
      res.status(409).json({ error: 'A release with this timestamp already exists. Retry.' });
      return;
    }

    await storage.copyFile(path, newPath);
    UpdateHelper.invalidateLatest(runtimeVersion);

    await DatabaseFactory.getDatabase().createRelease({
      path: newPath,
      runtimeVersion,
      timestamp: moment().utc().toString(),
      commitHash,
      // The column is NOT NULL, and the copy above has already gone live.
      // The prefix is how the dashboard list shows that a release is a rollback.
      commitMessage: `rollback to ${sourceStamp}: ${
        (typeof commitMessage === 'string' && commitMessage) || 'No message provided'
      }`.slice(0, 255),
      updateId,
    });

    res.status(200).json({ success: true, newPath });
  } catch (error) {
    console.error('Rollback error:', error);
    res.status(500).json({ error: 'Rollback failed' });
  }
}

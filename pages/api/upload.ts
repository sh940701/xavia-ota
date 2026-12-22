import crypto from 'crypto';
import formidable from 'formidable';
import fs from 'fs';
import moment from 'moment';
import { NextApiRequest, NextApiResponse } from 'next';

import { DatabaseFactory } from '../../apiUtils/database/DatabaseFactory';
import { StorageFactory } from '../../apiUtils/storage/StorageFactory';

import AdmZip from 'adm-zip';
import { ZipHelper } from '../../apiUtils/helpers/ZipHelper';
import { ReleaseHelper } from '../../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../../apiUtils/helpers/UpdateHelper';

export const config = {
  api: {
    bodyParser: false,
  },
};

// Hashing first gives timingSafeEqual the equal lengths it requires.
const isUploadKey = (key: string): boolean => {
  const digest = (value: string) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(key), digest(process.env.UPLOAD_KEY ?? ''));
};

export default async function uploadHandler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const form = formidable({});
  let files: formidable.Files = {};

  try {
    let fields: formidable.Fields;
    [fields, files] = await form.parse(req);
    const uploadKey = fields.uploadKey?.[0] || null;
    const file = files.file?.[0];
    const runtimeVersion = fields.runtimeVersion?.[0];
    const commitHash = fields.commitHash?.[0];
    const commitMessage = fields.commitMessage?.[0] || 'No message provided';

    if (!uploadKey || !file || !runtimeVersion || !commitHash) {
      res.status(400).json({ error: 'Missing upload key, file, runtime version or commit hash' });
      return;
    }

    if (!isUploadKey(uploadKey)) {
      res.status(400).json({ error: 'Upload failed: wrong upload key' });
      return;
    }

    if (!ReleaseHelper.isRuntimeVersion(runtimeVersion)) {
      res.status(400).json({ error: 'Invalid runtimeVersion' });
      return;
    }

    const storage = StorageFactory.getStorage();
    const timestamp = moment().utc().format('YYYYMMDDHHmmss');
    const updatePath = `updates/${runtimeVersion}`;

    // Store the zipped file as is
    const zipContent = fs.readFileSync(file.filepath);
    let zipFolder: AdmZip;
    try {
      zipFolder = new AdmZip(file.filepath);
    } catch {
      res.status(400).json({ error: 'Invalid zip file.' });
      return;
    }
    let metadataJsonFile: Buffer;
    let fileMetadata;
    try {
      metadataJsonFile = await ZipHelper.getFileFromZip(zipFolder, 'metadata.json');
      ({ fileMetadata } = JSON.parse(metadataJsonFile.toString()));
    } catch {
      res.status(400).json({ error: 'Invalid update bundle' });
      return;
    }

    const isBundle = (bundle: unknown) => typeof bundle === 'string' && bundle !== '';
    if (!isBundle(fileMetadata?.ios?.bundle) || !isBundle(fileMetadata?.android?.bundle)) {
      res.status(400).json({ error: 'Update must contain both ios and android bundles' });
      return;
    }

    // Without any of these every manifest request fails, and the zip would still hide the previous release.
    const missing = ['expoconfig.json', fileMetadata.ios.bundle, fileMetadata.android.bundle].find(
      (name) => !zipFolder.getEntry(name)
    );
    if (missing) {
      res.status(400).json({ error: `Update is missing ${missing}` });
      return;
    }

    const updateId = ReleaseHelper.updateId(metadataJsonFile, timestamp);

    // Release assets are cached as immutable, so a path is written only once.
    // Check-then-write: two requests within the same second can still both pass.
    const zipPath = `${updatePath}/${timestamp}.zip`;
    if (await storage.fileExists(zipPath)) {
      res.status(409).json({ error: 'A release with this timestamp already exists. Retry.' });
      return;
    }

    const path = await storage.uploadFile(zipPath, zipContent);
    UpdateHelper.invalidateLatest(runtimeVersion);

    await DatabaseFactory.getDatabase().createRelease({
      path,
      runtimeVersion,
      timestamp: moment().utc().toString(),
      commitHash,
      commitMessage: commitMessage.slice(0, 255),
      updateId,
    });

    res.status(200).json({ success: true, path });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  } finally {
    // formidable writes the files to disk before the key can be checked, and nothing else removes them.
    await Promise.all(
      Object.values(files)
        .flat()
        .map((file) => file && fs.promises.rm(file.filepath, { force: true }).catch(console.error))
    );
  }
}

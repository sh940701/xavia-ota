import AdmZip from 'adm-zip';
import moment from 'moment';
import { promisify } from 'util';
import zlib from 'zlib';

import { DatabaseFactory } from '../database/DatabaseFactory';
import { StorageFactory } from '../storage/StorageFactory';
import { PlatformName, platformRollbackMessage } from './releaseInfo';
import { ReleaseHelper } from './ReleaseHelper';
import { UpdateHelper } from './UpdateHelper';
import { withDeadline } from './withDeadline';
import { ZipHelper } from './ZipHelper';

/** The rollback was not done, and nothing was written. */
export class RollbackRefused extends Error {}

interface PlatformFiles {
  bundle: string;
  assets: { path: string }[];
}

const isPlatformFiles = (value: unknown): value is PlatformFiles => {
  const files = value as PlatformFiles | undefined;
  return (
    typeof files?.bundle === 'string' &&
    files.bundle !== '' &&
    Array.isArray(files.assets) &&
    files.assets.every((asset) => typeof asset?.path === 'string')
  );
};

const entryOf = (zip: AdmZip, name: string): AdmZip.IZipEntry => {
  const entry = zip.getEntry(name);
  if (!entry) throw new Error(`The release has no ${name}`);
  return entry;
};

const inflateRaw = promisify(zlib.inflateRaw);

// The file of one entry, checked against the checksum the zip records for it.
// - Not getData(): that inflates on the thread that answers devices.
// - Not getDataAsync(): on a damaged stream it never calls back (adm-zip 0.5.16 listens for no
//   zlib error), so the request would hang and hold `composing` until a restart.
const dataOf = async (entry: AdmZip.IZipEntry): Promise<Buffer> => {
  const stored = entry.getCompressedData();
  const { method } = entry.header;
  if (method !== 0 && method !== 8) {
    throw new Error(`${entry.entryName} is compressed with method ${method}`);
  }
  const data = method === 0 ? stored : await inflateRaw(stored);
  if (zlib.crc32(data) !== entry.header.crc) throw new Error(`${entry.entryName} is damaged`);
  return data;
};

/**
 * A release zip with `platform` as `source` has it and the other platform as `live` has it:
 * what the app's publish script builds for `--platform`, from two stored releases. It holds
 * only the files the two platforms point at, and the configuration of `source`, the side that
 * changes, as the publish script takes the configuration of the platform it builds.
 */
export async function composeRelease(
  source: AdmZip,
  live: AdmZip,
  platform: PlatformName
): Promise<{ zip: Buffer; metadataJson: Buffer }> {
  const other = platform === 'ios' ? 'android' : 'ios';
  const sourceMetadata = JSON.parse((await dataOf(entryOf(source, 'metadata.json'))).toString());
  const liveMetadata = JSON.parse((await dataOf(entryOf(live, 'metadata.json'))).toString());
  const rolledBack = sourceMetadata.fileMetadata?.[platform];
  const kept = liveMetadata.fileMetadata?.[other];
  if (!isPlatformFiles(rolledBack) || !isPlatformFiles(kept)) {
    throw new Error('metadata.json does not describe both platforms');
  }
  if (rolledBack.bundle === liveMetadata.fileMetadata?.[platform]?.bundle) {
    throw new RollbackRefused(`${platform} already serves that bundle`);
  }

  const metadataJson = Buffer.from(
    JSON.stringify({ ...sourceMetadata, fileMetadata: { [platform]: rolledBack, [other]: kept } })
  );
  const composed = new AdmZip();
  composed.addFile('metadata.json', metadataJson);
  // Asset files are named by their content, so a path both platforms use is the same file.
  const copied = new Map<string, AdmZip.IZipEntry>();
  const copy = async (from: AdmZip, name: string) => {
    if (copied.has(name)) return;
    const entry = entryOf(from, name);
    copied.set(name, entry);
    composed.addFile(name, await dataOf(entry));
  };
  await copy(source, 'expoconfig.json');
  for (const [from, files] of [
    [source, rolledBack],
    [live, kept],
  ] as const) {
    for (const name of [files.bundle, ...files.assets.map((asset) => asset.path)]) {
      await copy(from, name);
    }
  }
  // The promise form deflates off the thread that answers devices.
  const zip = await composed.toBufferPromise();

  // A file that is missing or damaged here would be a release no device can finish downloading:
  // read every file back out of the new zip, and compare it with its source.
  const written = new AdmZip(zip);
  for (const [name, entry] of Array.from(copied)) {
    const copy = written.getEntry(name);
    if (!copy || copy.header.crc !== entry.header.crc) {
      throw new Error(`The composed release does not hold ${name} as its source does`);
    }
    await dataOf(copy);
  }
  if (!(await dataOf(entryOf(written, 'metadata.json'))).equals(metadataJson)) {
    throw new Error('The composed release does not hold the metadata.json it was given');
  }
  return { zip, metadataJson };
}

// Composing holds two releases and the new one in memory, next to what devices are served from.
let composing = false;
// An upload that never ends would refuse every later platform rollback. One that ends after
// this still makes the release live; the dashboard says to check the list after a failure.
const UPLOAD_DEADLINE_MS = 120_000;

/**
 * Publishes a release that takes `platform` back to release `stamp` and leaves the other
 * platform on the bundle that is live.
 */
export async function rollBackPlatform(
  runtimeVersion: string,
  stamp: string,
  platform: PlatformName
): Promise<string> {
  if (composing) throw new RollbackRefused('Another rollback is being composed');
  composing = true;
  try {
    const storage = StorageFactory.getStorage();
    const directory = `updates/${runtimeVersion}`;
    const stamps = async () =>
      (await storage.listFiles(directory))
        .map((file) => file.name.replace(/\.zip$/, ''))
        .filter((name) => ReleaseHelper.isStamp(name))
        .sort();

    const before = await stamps();
    const liveStamp = before[before.length - 1];
    if (!before.includes(stamp) || stamp === liveStamp) {
      throw new RollbackRefused(`${stamp} is not an earlier release of ${runtimeVersion}`);
    }
    const database = DatabaseFactory.getDatabase();
    // Not getReleaseByPath(): it is the device path's lookup and leaves the message out
    // (Postgres) or returns the columns under their database names (Supabase).
    const source = (await database.listReleases()).find(
      (release) => release.path === `${directory}/${stamp}.zip`
    );
    if (!source) throw new RollbackRefused(`${stamp} has no record`);

    const { zip, metadataJson } = await composeRelease(
      await ZipHelper.getZipFromStorage(`${directory}/${stamp}`),
      await ZipHelper.getZipFromStorage(`${directory}/${liveStamp}`),
      platform
    );

    // What was composed carries the other platform as it was live when composing began.
    const timestamp = moment().utc().format('YYYYMMDDHHmmss');
    const after = await stamps();
    if (after[after.length - 1] !== liveStamp || timestamp <= liveStamp) {
      throw new RollbackRefused('Another release went live meanwhile');
    }
    const upload = storage.uploadFile(`${directory}/${timestamp}.zip`, zip);
    // Also when it ends after the deadline: the release is live from then on.
    upload.then(
      () => UpdateHelper.invalidateLatest(runtimeVersion),
      () => undefined
    );
    const newPath = await withDeadline(
      upload,
      UPLOAD_DEADLINE_MS,
      `upload of ${directory}/${timestamp}.zip`
    );

    await database.createRelease({
      path: newPath,
      runtimeVersion,
      timestamp: moment().utc().toString(),
      commitHash: source.commitHash,
      commitMessage: platformRollbackMessage(
        platform,
        liveStamp,
        stamp,
        source.commitMessage
      ).slice(0, 255),
      updateId: ReleaseHelper.updateId(metadataJson, timestamp),
    });
    return newPath;
  } finally {
    composing = false;
  }
}

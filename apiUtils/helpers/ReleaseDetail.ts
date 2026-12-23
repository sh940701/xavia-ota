import AdmZip from 'adm-zip';

import { StorageFactory } from '../storage/StorageFactory';
import { ReleaseHelper } from './ReleaseHelper';
import { withDeadline } from './withDeadline';

// A download that never ends would hold up every later read of a release.
const DOWNLOAD_DEADLINE_MS = 60_000;

export interface PlatformDetail {
  bundle: string;
  bundleSize: number;
  assetCount: number;
  assetsSize: number;
  /** Whether the release before serves the same bundle file. Null when there is none before. */
  sameAsPrevious: boolean | null;
}

export interface ReleaseDetail {
  /** `version` of the Expo config inside the zip. */
  appVersion: string | null;
  /** Stamp of the release before this one on the same runtime. */
  previous: string | null;
  ios: PlatformDetail | null;
  android: PlatformDetail | null;
}

type Summary = {
  appVersion: string | null;
  ios: Omit<PlatformDetail, 'sameAsPrevious'> | null;
  android: Omit<PlatformDetail, 'sameAsPrevious'> | null;
};

// A release zip never changes, so a summary is kept for the life of the process. It is a few
// strings and numbers per release. The zip itself is read outside ZipHelper's cache, which holds
// the zips devices are being served from.
const summaries = new Map<string, Promise<Summary>>();

export function resetReleaseDetailCacheForTest(): void {
  summaries.clear();
}

async function readSummary(zipPath: string): Promise<Summary> {
  const zip = new AdmZip(
    await withDeadline(
      StorageFactory.getStorage().downloadFile(zipPath),
      DOWNLOAD_DEADLINE_MS,
      `download of ${zipPath}`
    )
  );
  const json = (name: string) => {
    const entry = zip.getEntry(name);
    return entry ? JSON.parse(entry.getData().toString('utf-8')) : null;
  };
  const size = (name: string) => zip.getEntry(name)?.header.size ?? 0;

  const metadata = json('metadata.json');
  if (!metadata?.fileMetadata) {
    throw new Error(`No metadata.json in ${zipPath}`);
  }
  const platform = (name: 'ios' | 'android') => {
    const files = metadata.fileMetadata[name];
    if (typeof files?.bundle !== 'string') {
      return null;
    }
    const assets: { path: string }[] = Array.isArray(files.assets) ? files.assets : [];
    return {
      bundle: files.bundle,
      bundleSize: size(files.bundle),
      assetCount: assets.length,
      assetsSize: assets.reduce((sum, asset) => sum + size(asset.path), 0),
    };
  };

  const version = json('expoconfig.json')?.version;
  return {
    appVersion: typeof version === 'string' ? version : null,
    ios: platform('ios'),
    android: platform('android'),
  };
}

// A release zip is tens of MB and this process also serves devices, so zips are read one at a
// time, whatever the number of rows opened in the dashboard.
let reading: Promise<unknown> = Promise.resolve();

function summaryOf(zipPath: string): Promise<Summary> {
  let summary = summaries.get(zipPath);
  if (!summary) {
    summary = reading.then(() => readSummary(zipPath));
    reading = summary.catch(() => undefined);
    summaries.set(zipPath, summary);
    // A failed read is not remembered: storage may only have been unavailable.
    summary.catch(() => summaries.delete(zipPath));
  }
  return summary;
}

/** Null when storage holds no such release. */
export async function getReleaseDetail(
  runtimeVersion: string,
  stamp: string
): Promise<ReleaseDetail | null> {
  const storage = StorageFactory.getStorage();
  const directory = `updates/${runtimeVersion}`;
  if (!(await storage.fileExists(`${directory}/${stamp}.zip`))) {
    return null;
  }

  const stamps = (await storage.listFiles(directory))
    .map((file) => file.name.replace(/\.zip$/, ''))
    .filter((name) => ReleaseHelper.isStamp(name) && name < stamp)
    .sort();
  const previous = stamps.pop() ?? null;

  const summary = await summaryOf(`${directory}/${stamp}.zip`);
  // The comparison is extra: a previous zip that cannot be read must not hide this release.
  const before = previous
    ? await summaryOf(`${directory}/${previous}.zip`).catch(() => null)
    : null;
  const compare = (name: 'ios' | 'android'): PlatformDetail | null => {
    const platform = summary[name];
    return (
      platform && {
        ...platform,
        sameAsPrevious: before?.[name] ? before[name]!.bundle === platform.bundle : null,
      }
    );
  };

  return {
    appVersion: summary.appVersion,
    previous,
    ios: compare('ios'),
    android: compare('android'),
  };
}

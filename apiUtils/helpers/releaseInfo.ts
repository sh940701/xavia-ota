/**
 * What the dashboard can tell about a release from its row alone, without opening the zip.
 * Kept free of server imports, because the pages run it in the browser.
 */
export type PlatformName = 'ios' | 'android';

export interface ReleaseInfo {
  /** The message without the prefixes below. Empty when the publisher gave none. */
  message: string;
  /** Stamp of the release this one copies, when the rollback route made it. */
  rollbackOf: string | null;
  /** Set when the publish script built one platform and carried the other's live bundle. */
  onePlatform: { built: PlatformName; carried: PlatformName; carriedFrom: string } | null;
}

// Written by pages/api/rollback.ts.
const ROLLBACK_PREFIX = /^rollback to (\d{14}): /;
// Written by the app's publish script for `--platform <P>`.
const ONE_PLATFORM_PREFIX = /^\[(ios|android) only, (ios|android) <- (\d{14})\] /;
// What upload and rollback store when no message was sent.
const NO_MESSAGE = 'No message provided';

export function parseReleaseMessage(raw: string | null | undefined): ReleaseInfo {
  let message = raw ?? '';
  let rollbackOf: string | null = null;

  // A rollback of a rollback nests the prefix. The outermost names the release that was copied.
  for (let match = ROLLBACK_PREFIX.exec(message); match; match = ROLLBACK_PREFIX.exec(message)) {
    rollbackOf ??= match[1];
    message = message.slice(match[0].length);
  }

  let onePlatform: ReleaseInfo['onePlatform'] = null;
  const match = ONE_PLATFORM_PREFIX.exec(message);
  if (match && match[1] !== match[2]) {
    onePlatform = {
      built: match[1] as PlatformName,
      carried: match[2] as PlatformName,
      carriedFrom: match[3],
    };
    message = message.slice(match[0].length);
  }

  return { message: message === NO_MESSAGE ? '' : message, rollbackOf, onePlatform };
}

/** The release's name: the zip file name, YYYYMMDDHHmmss in UTC. Null for any other file. */
export function stampOfPath(path: string): string | null {
  return /(?:^|\/)(\d{14})\.zip$/.exec(path)?.[1] ?? null;
}

/**
 * `ota-dev.example.com`, `dev.example.com` and localhost serve development builds.
 * The last label is left out, so a production host on a `.dev` domain is not one of them.
 */
export function isDevHost(host: string | null): boolean {
  if (host === null) return false;
  const labels = host.split('.');
  const name = labels.length > 1 ? labels.slice(0, -1).join('.') : host;
  return /(^|[.-])dev([.-]|$)/.test(name) || host === 'localhost' || host === '127.0.0.1';
}

/** Host name of the HOST setting, which may or may not carry a scheme and a port. */
export function hostName(hostSetting: string | undefined): string | null {
  const host = (hostSetting ?? '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/:].*$/, '');
  return host || null;
}

export interface Downloads {
  ios: number;
  android: number;
  total: number;
}

/** One row of GET /api/releases. */
export interface ReleaseRow {
  id: string | null;
  path: string;
  runtimeVersion: string;
  timestamp: string;
  size: number;
  commitHash: string | null;
  commitMessage?: string | null;
  updateId: string | null;
  downloads: Downloads;
}

export interface RuntimeGroup {
  runtimeVersion: string;
  /** Newest first, so the first one is what the manifest serves. */
  releases: ReleaseRow[];
  totalDownloads: Downloads;
}

// Stamped releases by stamp, as the manifest orders them. Any other file goes last.
const byNewest = (a: ReleaseRow, b: ReleaseRow) =>
  (stampOfPath(b.path) ?? '').localeCompare(stampOfPath(a.path) ?? '') ||
  new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();

/** Runtimes in the order of their latest publish, each with its releases newest first. */
export function groupByRuntime(releases: ReleaseRow[]): RuntimeGroup[] {
  const groups = new Map<string, ReleaseRow[]>();
  for (const release of [...releases].sort(byNewest)) {
    groups.set(release.runtimeVersion, [...(groups.get(release.runtimeVersion) ?? []), release]);
  }
  return Array.from(groups, ([runtimeVersion, rows]) => ({
    runtimeVersion,
    releases: rows,
    totalDownloads: rows.reduce(
      (sum, row) => ({
        ios: sum.ios + row.downloads.ios,
        android: sum.android + row.downloads.android,
        total: sum.total + row.downloads.total,
      }),
      { ios: 0, android: 0, total: 0 }
    ),
  }));
}

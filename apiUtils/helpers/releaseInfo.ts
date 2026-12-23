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

/** `ota-dev.example.com`, `dev.example.com` and localhost serve development builds. */
export function isDevHost(host: string | null): boolean {
  return host !== null && /(^|[.-])dev([.-]|$)|^localhost$|^127\.0\.0\.1$/.test(host);
}

/** Host name of the HOST setting, which may or may not carry a scheme and a port. */
export function hostName(hostSetting: string | undefined): string | null {
  const host = (hostSetting ?? '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/:].*$/, '');
  return host || null;
}

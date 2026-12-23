import { activeReleasePaths } from '../apiUtils/helpers/activeReleases';
import {
  groupByRuntime,
  hostName,
  isDevHost,
  parseReleaseMessage,
  platformOrigin,
  stampOfPath,
} from '../apiUtils/helpers/releaseInfo';

describe('parseReleaseMessage', () => {
  it('leaves a plain message alone', () => {
    expect(parseReleaseMessage('fix: login')).toEqual({
      message: 'fix: login',
      rollbackOf: null,
      onePlatform: null,
      platformRollback: false,
    });
  });

  it('reads the one-platform prefix of the publish script', () => {
    expect(parseReleaseMessage('[android only, ios <- 20261222182224] fix: login')).toEqual({
      message: 'fix: login',
      rollbackOf: null,
      onePlatform: { built: 'android', carried: 'ios', carriedFrom: '20261222182224' },
      platformRollback: false,
    });
  });

  it('reads a rollback of a one-platform release', () => {
    expect(
      parseReleaseMessage('rollback to 20261222182840: [ios only, android <- 20261222182224] a')
    ).toEqual({
      message: 'a',
      rollbackOf: '20261222182840',
      onePlatform: { built: 'ios', carried: 'android', carriedFrom: '20261222182224' },
      platformRollback: false,
    });
  });

  it('names the copied release when rollbacks nest', () => {
    const info = parseReleaseMessage('rollback to 20261222000002: rollback to 20261222000001: a');
    expect(info.rollbackOf).toBe('20261222000002');
    expect(info.message).toBe('a');
  });

  it('reads a rollback of one platform', () => {
    expect(
      parseReleaseMessage('[ios only, android <- 20261222182840] rollback to 20261222182224: a')
    ).toEqual({
      message: 'a',
      rollbackOf: '20261222182224',
      onePlatform: { built: 'ios', carried: 'android', carriedFrom: '20261222182840' },
      platformRollback: true,
    });
  });

  it('reads a whole rollback of a release that rolled back one platform', () => {
    expect(
      parseReleaseMessage(
        'rollback to 20261223000000: [ios only, android <- 20261222182840] rollback to 20261222182224: a'
      )
    ).toEqual({
      message: 'a',
      rollbackOf: '20261223000000',
      onePlatform: { built: 'ios', carried: 'android', carriedFrom: '20261222182840' },
      platformRollback: false,
    });
  });

  it('treats the stored placeholder and a missing message as no message', () => {
    expect(parseReleaseMessage('rollback to 20261222000001: No message provided').message).toBe('');
    expect(parseReleaseMessage(null).message).toBe('');
    expect(parseReleaseMessage(undefined).message).toBe('');
  });

  it('does not read a prefix from the middle of a message', () => {
    const raw = 'note: [ios only, android <- 20261222182224] and rollback to 20261222000001: x';
    expect(parseReleaseMessage(raw)).toEqual({
      message: raw,
      rollbackOf: null,
      onePlatform: null,
      platformRollback: false,
    });
  });

  it('ignores a prefix that names one platform twice', () => {
    const raw = '[ios only, ios <- 20261222182224] a';
    expect(parseReleaseMessage(raw).onePlatform).toBeNull();
    expect(parseReleaseMessage(raw).message).toBe(raw);
  });
});

describe('platformOrigin', () => {
  const origins = (raw: string) => {
    const info = parseReleaseMessage(raw);
    return [platformOrigin(info, 'ios'), platformOrigin(info, 'android')];
  };

  it('tells a new bundle, a kept one and a copy apart', () => {
    expect(origins('fix: login')).toEqual(['built', 'built']);
    expect(origins('[ios only, android <- 20261222182840] a')).toEqual(['built', 'carried']);
    expect(origins('rollback to 20261222182224: a')).toEqual(['copied', 'copied']);
    expect(origins('[ios only, android <- 20261222182840] rollback to 20261222182224: a')).toEqual([
      'copied',
      'carried',
    ]);
  });

  it('calls both platforms copies when a one-platform release is rolled back to whole', () => {
    expect(origins('rollback to 20261223000000: [ios only, android <- 20261222182840] a')).toEqual([
      'copied',
      'copied',
    ]);
    expect(
      origins(
        'rollback to 20261223000000: [ios only, android <- 20261222182840] rollback to 20261222182224: a'
      )
    ).toEqual(['copied', 'copied']);
  });
});

describe('stampOfPath', () => {
  it('returns the stamp of a release zip only', () => {
    expect(stampOfPath('updates/2.8.3/20261222182224.zip')).toBe('20261222182224');
    expect(stampOfPath('updates/2.8.3/backup.zip')).toBeNull();
    expect(stampOfPath('updates/2.8.3/20261222182224.zip.bak')).toBeNull();
  });
});

describe('hostName and isDevHost', () => {
  it('strips the scheme, the port and the path', () => {
    expect(hostName('https://ota.syeong.com')).toBe('ota.syeong.com');
    expect(hostName('http://localhost:3001/')).toBe('localhost');
    expect(hostName('ota-dev.syeong.com')).toBe('ota-dev.syeong.com');
    expect(hostName(undefined)).toBeNull();
    expect(hostName('  ')).toBeNull();
  });

  it('tells a development host from a production one', () => {
    expect(isDevHost('ota-dev.syeong.com')).toBe(true);
    expect(isDevHost('dev.example.com')).toBe(true);
    expect(isDevHost('localhost')).toBe(true);
    expect(isDevHost('ota.syeong.com')).toBe(false);
    expect(isDevHost('devices.example.com')).toBe(false);
    expect(isDevHost('ota.example.dev')).toBe(false);
    expect(isDevHost('ota-dev.example.dev')).toBe(true);
    expect(isDevHost(null)).toBe(false);
  });
});

describe('groupByRuntime', () => {
  const row = (runtimeVersion: string, name: string, ios = 0, android = 0) => ({
    id: name,
    path: `updates/${runtimeVersion}/${name}`,
    runtimeVersion,
    timestamp: '2026-12-22T00:00:00.000Z',
    size: 1,
    commitHash: 'abc',
    updateId: null,
    downloads: { ios, android, total: ios + android },
  });
  const rows = [
    row('1.0.0', 'backup.zip'),
    row('1.0.0', '20261222061033.zip', 1, 2),
    row('2.0.0', '20261101000000.zip'),
    row('1.0.0', '20261222071033.zip', 3, 4),
    row('2.0.0', '20261201000000.zip'),
  ];

  it('puts the release the manifest serves first in every runtime', () => {
    const live = activeReleasePaths(rows);
    const groups = groupByRuntime(rows);

    expect(groups.map((group) => group.runtimeVersion)).toEqual(['1.0.0', '2.0.0']);
    for (const group of groups) {
      expect(live.has(group.releases[0].path)).toBe(true);
    }
    expect(groups[0].releases.map((release) => release.path)).toEqual([
      'updates/1.0.0/20261222071033.zip',
      'updates/1.0.0/20261222061033.zip',
      'updates/1.0.0/backup.zip',
    ]);
  });

  it('adds up what each runtime sent per platform', () => {
    expect(groupByRuntime(rows)[0].totalDownloads).toEqual({ ios: 4, android: 6, total: 10 });
  });
});

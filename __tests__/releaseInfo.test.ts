import {
  hostName,
  isDevHost,
  parseReleaseMessage,
  stampOfPath,
} from '../apiUtils/helpers/releaseInfo';

describe('parseReleaseMessage', () => {
  it('leaves a plain message alone', () => {
    expect(parseReleaseMessage('fix: login')).toEqual({
      message: 'fix: login',
      rollbackOf: null,
      onePlatform: null,
    });
  });

  it('reads the one-platform prefix of the publish script', () => {
    expect(parseReleaseMessage('[android only, ios <- 20261222182224] fix: login')).toEqual({
      message: 'fix: login',
      rollbackOf: null,
      onePlatform: { built: 'android', carried: 'ios', carriedFrom: '20261222182224' },
    });
  });

  it('reads a rollback of a one-platform release', () => {
    expect(
      parseReleaseMessage('rollback to 20261222182840: [ios only, android <- 20261222182224] a')
    ).toEqual({
      message: 'a',
      rollbackOf: '20261222182840',
      onePlatform: { built: 'ios', carried: 'android', carriedFrom: '20261222182224' },
    });
  });

  it('names the copied release when rollbacks nest', () => {
    const info = parseReleaseMessage('rollback to 20261222000002: rollback to 20261222000001: a');
    expect(info.rollbackOf).toBe('20261222000002');
    expect(info.message).toBe('a');
  });

  it('treats the stored placeholder and a missing message as no message', () => {
    expect(parseReleaseMessage('rollback to 20261222000001: No message provided').message).toBe('');
    expect(parseReleaseMessage(null).message).toBe('');
    expect(parseReleaseMessage(undefined).message).toBe('');
  });

  it('does not read a prefix from the middle of a message', () => {
    const raw = 'note: [ios only, android <- 20261222182224] and rollback to 20261222000001: x';
    expect(parseReleaseMessage(raw)).toEqual({ message: raw, rollbackOf: null, onePlatform: null });
  });

  it('ignores a prefix that names one platform twice', () => {
    const raw = '[ios only, ios <- 20261222182224] a';
    expect(parseReleaseMessage(raw).onePlatform).toBeNull();
    expect(parseReleaseMessage(raw).message).toBe(raw);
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
    expect(isDevHost(null)).toBe(false);
  });
});

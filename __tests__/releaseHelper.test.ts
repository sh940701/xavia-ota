import AdmZip from 'adm-zip';

import { HashHelper } from '../apiUtils/helpers/HashHelper';
import { ReleaseHelper } from '../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';

const meta = Buffer.from('{"fileMetadata":{"ios":{},"android":{}}}');

describe('ReleaseHelper', () => {
  it('reads the stamp from a bundle path with or without .zip', () => {
    expect(ReleaseHelper.stampFromBundlePath('updates/2.9.0/20261222051033')).toBe(
      '20261222051033'
    );
    expect(ReleaseHelper.stampFromBundlePath('updates/2.9.0/20261222051033.zip')).toBe(
      '20261222051033'
    );
  });
  it('rejects a path whose last segment is not 14 digits', () => {
    expect(() => ReleaseHelper.stampFromBundlePath('updates/2.9.0/latest')).toThrow(
      'Invalid release path'
    );
  });
  it('turns the stamp into a stable ISO time', () => {
    expect(ReleaseHelper.createdAtFromStamp('20261222051033')).toBe('2026-12-22T05:10:33.000Z');
  });
  it('keeps the id formula fixed', () => {
    expect(ReleaseHelper.updateId(meta, '20261222051033')).toBe(
      'f985cc7c-3ac8-63f1-1295-f077697dbb1c'
    );
  });
  it('gives the same bundle a different id per release', () => {
    const a = ReleaseHelper.updateId(meta, '20261222051033');
    const b = ReleaseHelper.updateId(meta, '20261222051034');
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
    expect(ReleaseHelper.updateId(meta, '20261222051033')).toBe(a);
  });

  it.each(['1', '2.9.1', '1.0.0-rc_1', 'a'.repeat(64)])('accepts runtime version %p', (value) => {
    expect(ReleaseHelper.isRuntimeVersion(value)).toBe(true);
  });
  it.each(['', '.', '..', '../x', 'a/b', '-1', '1.0 0', '1.0.0\n', 'a'.repeat(65)])(
    'rejects runtime version %p',
    (value) => {
      expect(ReleaseHelper.isRuntimeVersion(value)).toBe(false);
    }
  );
});

describe('UpdateHelper.getMetadataAsync', () => {
  afterEach(() => jest.restoreAllMocks());

  it('derives createdAt and id from the release stamp', async () => {
    jest.spyOn(ZipHelper, 'getZipFromStorage').mockResolvedValue({} as AdmZip);
    jest.spyOn(ZipHelper, 'getFileFromZip').mockResolvedValue(meta);

    const { createdAt, id } = await UpdateHelper.getMetadataAsync({
      updateBundlePath: 'updates/2.9.0/20261222051033',
      runtimeVersion: '2.9.0',
    });

    expect(createdAt).toBe('2026-12-22T05:10:33.000Z');
    expect(HashHelper.convertSHA256HashToUUID(id)).toBe(
      ReleaseHelper.updateId(meta, '20261222051033')
    );
  });
});

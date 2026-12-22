import { createMocks } from 'node-mocks-http';

import { UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { FileNotFoundInZipError, ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';
import assetsEndpoint from '../pages/api/assets';

jest.mock('../apiUtils/helpers/UpdateHelper');
// The error class stays real: the endpoint tells a missing file apart with `instanceof`.
jest.mock('../apiUtils/helpers/ZipHelper', () => ({
  ...jest.requireActual('../apiUtils/helpers/ZipHelper'),
  ZipHelper: { getZipFromStorage: jest.fn(), getFileFromZip: jest.fn() },
}));
jest.mock('../apiUtils/storage/StorageFactory');

describe('Assets API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should return 400 if asset path is missing', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      query: {
        platform: 'ios',
        runtimeVersion: '1.0.0',
      },
    });

    await assetsEndpoint(req, res);
    expect(res._getStatusCode()).toBe(400);
  });

  it('should return 400 if platform is invalid', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      query: {
        asset: 'test.png',
        platform: 'web',
        runtimeVersion: '1.0.0',
      },
    });

    await assetsEndpoint(req, res);
    expect(res._getStatusCode()).toBe(400);
  });

  it('should serve asset successfully', async () => {
    const mockMetadata = {
      metadataJson: {
        fileMetadata: {
          ios: {
            assets: [{ path: 'test.png', ext: '.png' }],
            bundle: 'bundle.js',
          },
        },
      },
    };

    (UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock).mockResolvedValue(
      'path/to/update'
    );
    (UpdateHelper.getMetadataAsync as jest.Mock).mockResolvedValue(mockMetadata);
    (ZipHelper.getZipFromStorage as jest.Mock).mockResolvedValue({});
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('test'));

    const { req, res } = createMocks({
      method: 'GET',
      query: {
        asset: 'test.png',
        platform: 'ios',
        runtimeVersion: '1.0.0',
      },
    });

    await assetsEndpoint(req, res);
    expect(res._getStatusCode()).toBe(200);
    expect(res._getData()).toMatchSnapshot();
  });

  describe('release pinning', () => {
    const latest = UpdateHelper.getLatestUpdateBundlePathForRuntimeVersionAsync as jest.Mock;
    const getZip = ZipHelper.getZipFromStorage as jest.Mock;
    const getFile = ZipHelper.getFileFromZip as jest.Mock;
    const fileExists = jest.fn();

    const request = async (query: Record<string, string | string[]> = {}) => {
      const { req, res } = createMocks({
        method: 'GET',
        query: { asset: 'assets/abc', platform: 'ios', runtimeVersion: '2.9.1', ...query },
      });
      await assetsEndpoint(req, res);
      return res;
    };

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      (StorageFactory.getStorage as jest.Mock).mockReturnValue({ fileExists });
      fileExists.mockResolvedValue(true);
      latest.mockResolvedValue('updates/2.9.1/20261222061033');
      (UpdateHelper.getMetadataAsync as jest.Mock).mockResolvedValue({
        metadataJson: {
          fileMetadata: { ios: { assets: [{ path: 'assets/abc', ext: 'png' }], bundle: 'b.js' } },
        },
      });
      getZip.mockResolvedValue({});
      getFile.mockResolvedValue(Buffer.from('test'));
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('serves from the pinned release with an immutable cache header', async () => {
      const res = await request({ release: '20261222051033' });

      expect(res._getStatusCode()).toBe(200);
      expect(getZip).toHaveBeenCalledWith('updates/2.9.1/20261222051033');
      expect(latest).not.toHaveBeenCalled();
      expect(res.getHeader('content-type')).toBe('image/png');
      expect(res.getHeader('cache-control')).toBe('public, max-age=31536000, immutable');
    });

    it('serves the latest release without a cache header when release is absent', async () => {
      const res = await request();

      expect(res._getStatusCode()).toBe(200);
      expect(getZip).toHaveBeenCalledWith('updates/2.9.1/20261222061033');
      expect(res.getHeader('cache-control')).toBeUndefined();
    });

    const stamp = '20261222051033';
    const invalid = ['../x', '', '2026122205103', '202612220510330', [stamp, stamp]];

    it.each(invalid)('rejects release %p without reading storage', async (release) => {
      const res = await request({ release });

      expect(res._getStatusCode()).toBe(400);
      expect(res._getJSONData()).toEqual({ error: 'Invalid release.' });
      expect(res.getHeader('cache-control')).toBeUndefined();
      expect(latest).not.toHaveBeenCalled();
      expect(getZip).not.toHaveBeenCalled();
      expect(StorageFactory.getStorage).not.toHaveBeenCalled();
    });

    it.each([{ release: '20261222051033' }, {}] as Record<string, string>[])(
      'returns 404 for a file that is not in the zip (%p)',
      async (query) => {
        getFile.mockRejectedValue(new FileNotFoundInZipError('File not found in zip: assets/abc'));
        const res = await request(query);

        expect(res._getStatusCode()).toBe(404);
        expect(res._getJSONData()).toEqual({ error: 'Asset not found.' });
        expect(res.getHeader('cache-control')).toBeUndefined();
      }
    );

    it.each([
      { platform: 'android' },
      { platform: 'android', asset: 'b.js' },
      { asset: 'metadata.json' },
    ] as Record<string, string>[])(
      'returns 404 for an asset the release does not list for the platform (%p)',
      async (query) => {
        const res = await request({ release: '20261222051033', ...query });

        expect(res._getStatusCode()).toBe(404);
        expect(res._getJSONData()).toEqual({ error: 'Asset not found.' });
        expect(res.getHeader('cache-control')).toBeUndefined();
      }
    );

    it('returns 404 when the pinned zip does not exist', async () => {
      getZip.mockRejectedValue(new Error('ENOENT'));
      fileExists.mockResolvedValue(false);
      const res = await request({ release: '20261222051033' });

      expect(res._getStatusCode()).toBe(404);
      expect(res._getJSONData()).toEqual({ error: 'Asset not found.' });
      expect(fileExists).toHaveBeenCalledWith('updates/2.9.1/20261222051033.zip');
      expect(res.getHeader('cache-control')).toBeUndefined();
    });

    it('returns 500 when the pinned zip exists but cannot be read', async () => {
      getZip.mockRejectedValue(new Error('storage down'));
      const res = await request({ release: '20261222051033' });

      expect(res._getStatusCode()).toBe(500);
      expect(res.getHeader('cache-control')).toBeUndefined();
    });
  });
});

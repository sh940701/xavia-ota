import { GCSStorage } from '../apiUtils/storage/GCSStorage';

const mockGetFiles = jest.fn();
jest.mock('@google-cloud/storage', () => ({
  Storage: jest.fn(() => ({ bucket: () => ({ getFiles: mockGetFiles }) })),
}));

describe('GCSStorage.listFiles', () => {
  beforeEach(() => {
    process.env.GCP_BUCKET_NAME = 'test-bucket';
    mockGetFiles.mockReset().mockResolvedValue([[]]);
  });

  it.each(['updates/2.9.1', 'updates/2.9.1/'])(
    'lists only the files inside %s',
    async (directory) => {
      await new GCSStorage().listFiles(directory);
      expect(mockGetFiles).toHaveBeenCalledWith({ prefix: 'updates/2.9.1/' });
    }
  );
});

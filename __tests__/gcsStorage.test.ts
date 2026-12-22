import { Storage } from '@google-cloud/storage';

import { GCSStorage } from '../apiUtils/storage/GCSStorage';

const mockGetFiles = jest.fn();
const mockDownload = jest.fn();
jest.mock('@google-cloud/storage', () => ({
  Storage: jest.fn(() => ({
    bucket: () => ({ getFiles: mockGetFiles, file: () => ({ download: mockDownload }) }),
  })),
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

describe('GCSStorage time limits', () => {
  beforeEach(() => {
    process.env.GCP_BUCKET_NAME = 'test-bucket';
    jest.useFakeTimers('modern');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives the client a request timeout', () => {
    new GCSStorage();
    expect(Storage).toHaveBeenLastCalledWith({ timeout: 30000 });
  });

  it('rejects a download that has not finished after five minutes', async () => {
    mockDownload.mockReturnValue(new Promise(() => {}));
    let error: Error | undefined;
    new GCSStorage().downloadFile('updates/a.zip').catch((e) => (error = e));

    jest.advanceTimersByTime(299999);
    await Promise.resolve();
    expect(error).toBeUndefined();
    jest.advanceTimersByTime(1);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(error?.message).toBe('GCS download timed out after 300000 ms');
  });
});

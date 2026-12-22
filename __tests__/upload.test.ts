import formidable from 'formidable';
import { createMocks } from 'node-mocks-http';
import fs from 'fs';
import AdmZip from 'adm-zip';

import { DatabaseFactory } from '../apiUtils/database/DatabaseFactory';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { ReleaseHelper } from '../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import uploadHandler from '../pages/api/upload';

jest.mock('../apiUtils/database/DatabaseFactory');
jest.mock('../apiUtils/storage/StorageFactory');
jest.mock('../apiUtils/helpers/ZipHelper');
jest.mock('formidable');
jest.mock('adm-zip');

const BOTH_PLATFORMS = 'Update must contain both ios and android bundles';

describe('Upload API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should return 405 for non-POST requests', async () => {
    const { req, res } = createMocks({ method: 'GET' });
    await uploadHandler(req, res);
    expect(res._getStatusCode()).toBe(405);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should handle file upload successfully', async () => {
    // Mock form data
    const mockForm = {
      parse: jest.fn().mockResolvedValue([
        {
          uploadKey: [process.env.UPLOAD_KEY],
          runtimeVersion: ['1.0.0'],
          commitHash: ['abc123'],
          commitMessage: ['Test commit message'],
        },
        {
          file: [{ filepath: 'test.zip' }],
        },
      ]),
    };
    (formidable as unknown as jest.Mock).mockReturnValue(mockForm);

    // Mock file system
    const mockFileContent = Buffer.from('test file content');
    jest.spyOn(fs, 'readFileSync').mockReturnValue(mockFileContent);

    // Mock AdmZip
    const mockZipFolder = {} as AdmZip;
    (AdmZip as unknown as jest.Mock).mockImplementation(() => mockZipFolder);

    // Mock ZipHelper
    const mockMetadataContent = Buffer.from(
      '{"version":"1.0.0","fileMetadata":{"ios":{"bundle":"ios.js"},"android":{"bundle":"android.js"}}}'
    );
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(mockMetadataContent);

    // Mock storage and database
    const mockStorage = {
      uploadFile: jest.fn().mockResolvedValue('updates/1.0.0/timestamp.zip'),
    };
    const mockDatabase = {
      createRelease: jest.fn().mockResolvedValue(true),
    };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    // Execute test
    const { req, res } = createMocks({ method: 'POST' });
    await uploadHandler(req, res);

    // Verify results
    expect(res._getStatusCode()).toBe(200);
    expect(JSON.parse(res._getData())).toMatchSnapshot();

    // Verify all mocks were called correctly
    expect(mockStorage.uploadFile).toHaveBeenCalled();
    expect(mockDatabase.createRelease).toHaveBeenCalledWith({
      path: 'updates/1.0.0/timestamp.zip',
      runtimeVersion: '1.0.0',
      timestamp: expect.any(String),
      commitHash: 'abc123',
      commitMessage: 'Test commit message',
      updateId: ReleaseHelper.updateId(
        mockMetadataContent,
        ReleaseHelper.stampFromBundlePath(mockStorage.uploadFile.mock.calls[0][0])
      ),
    });
    expect(ZipHelper.getFileFromZip).toHaveBeenCalledWith(mockZipFolder, 'metadata.json');
  });

  it('should give the same zip a new update id on every upload', async () => {
    const metadata = Buffer.from(
      '{"version":"1.0.0","fileMetadata":{"ios":{"bundle":"ios.js"},"android":{"bundle":"android.js"}}}'
    );
    (formidable as unknown as jest.Mock).mockReturnValue({
      parse: jest.fn().mockResolvedValue([
        {
          uploadKey: [process.env.UPLOAD_KEY],
          runtimeVersion: ['1.0.0'],
          commitHash: ['abc123'],
        },
        { file: [{ filepath: 'test.zip' }] },
      ]),
    });
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('test file content'));
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(metadata);
    const mockStorage = { uploadFile: jest.fn(async (path: string) => path) };
    const mockDatabase = { createRelease: jest.fn().mockResolvedValue(true) };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    jest.useFakeTimers();
    try {
      for (const now of ['2026-12-22T05:10:33Z', '2026-12-22T05:10:34Z']) {
        jest.setSystemTime(new Date(now));
        const { req, res } = createMocks({ method: 'POST' });
        await uploadHandler(req, res);
        expect(res._getStatusCode()).toBe(200);
      }
    } finally {
      jest.useRealTimers();
    }

    const [first, second] = mockDatabase.createRelease.mock.calls.map(([release]) => release);
    expect(first.updateId).toBe(ReleaseHelper.updateId(metadata, '20261222051033'));
    expect(second.updateId).toBe(ReleaseHelper.updateId(metadata, '20261222051034'));
    expect(first.updateId).not.toBe(second.updateId);
  });

  it('should invalidate the latest release cache once the zip is stored', async () => {
    (formidable as unknown as jest.Mock).mockReturnValue({
      parse: jest.fn().mockResolvedValue([
        {
          uploadKey: [process.env.UPLOAD_KEY],
          runtimeVersion: ['1.0.0'],
          commitHash: ['abc123'],
        },
        { file: [{ filepath: 'test.zip' }] },
      ]),
    });
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('test file content'));
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(
      Buffer.from('{"fileMetadata":{"ios":{"bundle":"i.js"},"android":{"bundle":"a.js"}}}')
    );
    (StorageFactory.getStorage as jest.Mock).mockReturnValue({
      uploadFile: jest.fn(async (path: string) => path),
    });
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
      createRelease: jest.fn().mockRejectedValue(new Error('db down')),
    });
    const invalidate = jest.spyOn(UpdateHelper, 'invalidateLatest');
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});

    const { req, res } = createMocks({ method: 'POST' });
    await uploadHandler(req, res);

    // The zip is already the latest in storage, even though the database insert failed.
    expect(res._getStatusCode()).toBe(500);
    expect(invalidate).toHaveBeenCalledWith('1.0.0');
  });

  it.each([
    ['only ios', '{"fileMetadata":{"ios":{"bundle":"ios.js"}}}', BOTH_PLATFORMS],
    ['only android', '{"fileMetadata":{"android":{"bundle":"android.js"}}}', BOTH_PLATFORMS],
    ['no metadata.json', null, 'Invalid update bundle'],
    ['metadata.json that is not JSON', 'not json', 'Invalid update bundle'],
  ])('should reject a zip with %s and store nothing', async (_name, metadata, error) => {
    (formidable as unknown as jest.Mock).mockReturnValue({
      parse: jest.fn().mockResolvedValue([
        {
          uploadKey: [process.env.UPLOAD_KEY],
          runtimeVersion: ['1.0.0'],
          commitHash: ['abc123'],
        },
        { file: [{ filepath: 'test.zip' }] },
      ]),
    });
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('test file content'));
    if (metadata === null) {
      (ZipHelper.getFileFromZip as jest.Mock).mockRejectedValue(new Error('File not found in zip'));
    } else {
      (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from(metadata));
    }
    const mockStorage = { uploadFile: jest.fn() };
    const mockDatabase = { createRelease: jest.fn() };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    const { req, res } = createMocks({ method: 'POST' });
    await uploadHandler(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error });
    expect(mockStorage.uploadFile).not.toHaveBeenCalled();
    expect(mockDatabase.createRelease).not.toHaveBeenCalled();
  });

  it('should return 400 for missing required fields', async () => {
    const mockForm = {
      parse: jest.fn().mockResolvedValue([{}, {}]),
    };

    (formidable as unknown as jest.Mock).mockReturnValue(mockForm);

    const { req, res } = createMocks({ method: 'POST' });
    await uploadHandler(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });
});

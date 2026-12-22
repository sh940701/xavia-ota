import formidable from 'formidable';
import { createMocks } from 'node-mocks-http';
import fs from 'fs';
import os from 'os';
import path from 'path';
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
const METADATA = Buffer.from(
  '{"version":"1.0.0","fileMetadata":{"ios":{"bundle":"ios.js"},"android":{"bundle":"android.js"}}}'
);

describe('Upload API', () => {
  const zipWith = (...missing: string[]) => ({
    getEntry: (name: string) => (missing.includes(name) ? null : {}),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (AdmZip as unknown as jest.Mock).mockImplementation(() => zipWith());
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
    const mockZipFolder = zipWith() as unknown as AdmZip;
    (AdmZip as unknown as jest.Mock).mockImplementation(() => mockZipFolder);

    // Mock ZipHelper
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(METADATA);

    // Mock storage and database
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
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
        METADATA,
        ReleaseHelper.stampFromBundlePath(mockStorage.uploadFile.mock.calls[0][0])
      ),
    });
    expect(ZipHelper.getFileFromZip).toHaveBeenCalledWith(mockZipFolder, 'metadata.json');
  });

  it('should give the same zip a new update id on every upload', async () => {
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
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(METADATA);
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
      uploadFile: jest.fn(async (path: string) => path),
    };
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
    expect(first.updateId).toBe(ReleaseHelper.updateId(METADATA, '20261222051033'));
    expect(second.updateId).toBe(ReleaseHelper.updateId(METADATA, '20261222051034'));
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
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(METADATA);
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
      uploadFile: jest.fn(async (path: string) => path),
    };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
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
    expect(mockStorage.uploadFile.mock.invocationCallOrder[0]).toBeLessThan(
      invalidate.mock.invocationCallOrder[0]
    );
  });

  it.each([
    ['only ios', '{"fileMetadata":{"ios":{"bundle":"ios.js"}}}', BOTH_PLATFORMS],
    ['only android', '{"fileMetadata":{"android":{"bundle":"android.js"}}}', BOTH_PLATFORMS],
    ['no metadata.json', null, 'Invalid update bundle'],
    ['metadata.json that is not JSON', 'not json', 'Invalid update bundle'],
    [
      'an empty bundle name',
      '{"fileMetadata":{"ios":{"bundle":""},"android":{"bundle":"android.js"}}}',
      BOTH_PLATFORMS,
    ],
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
    const mockStorage = { fileExists: jest.fn().mockResolvedValue(false), uploadFile: jest.fn() };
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

  const uploadWith = async (
    uploadKey: string,
    commitMessage = 'm',
    runtimeVersion = '1.0.0',
    fileExists = jest.fn().mockResolvedValue(false),
    filepath = 'test.zip'
  ) => {
    (formidable as unknown as jest.Mock).mockReturnValue({
      parse: jest.fn().mockResolvedValue([
        {
          uploadKey: [uploadKey],
          runtimeVersion: [runtimeVersion],
          commitHash: ['abc123'],
          commitMessage: [commitMessage],
        },
        { file: [{ filepath }] },
      ]),
    });
    jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('test file content'));
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(METADATA);
    const storage = { fileExists, uploadFile: jest.fn(async (path: string) => path) };
    const database = { createRelease: jest.fn().mockResolvedValue(true) };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(storage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(database);

    const { req, res } = createMocks({ method: 'POST' });
    await uploadHandler(req, res);
    return { res, storage, database };
  };

  it.each([
    ['of another length', `${process.env.UPLOAD_KEY}x`],
    ['of the same length', 'x'.repeat(String(process.env.UPLOAD_KEY).length)],
  ])('should reject an upload key %s', async (_name, key) => {
    const { res, storage } = await uploadWith(key);
    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Upload failed: wrong upload key' });
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it('should reject every key when the server has none', async () => {
    const configured = process.env.UPLOAD_KEY;
    delete process.env.UPLOAD_KEY;
    try {
      const { res } = await uploadWith('any');
      expect(res._getStatusCode()).toBe(400);
    } finally {
      if (configured !== undefined) process.env.UPLOAD_KEY = configured;
    }
  });

  it('should cut a commit message to 255 characters', async () => {
    const { database } = await uploadWith(process.env.UPLOAD_KEY as string, 'm'.repeat(300));
    expect(database.createRelease.mock.calls[0][0].commitMessage).toHaveLength(255);
  });

  it.each(['expoconfig.json', 'ios.js', 'android.js'])(
    'should reject a zip without %s and store nothing',
    async (missing) => {
      (AdmZip as unknown as jest.Mock).mockImplementation(() => zipWith(missing));

      const { res, storage, database } = await uploadWith(process.env.UPLOAD_KEY as string);

      expect(res._getStatusCode()).toBe(400);
      expect(JSON.parse(res._getData())).toEqual({ error: `Update is missing ${missing}` });
      expect(storage.uploadFile).not.toHaveBeenCalled();
      expect(database.createRelease).not.toHaveBeenCalled();
    }
  );

  it('should return 400 for a file that is not a zip', async () => {
    (AdmZip as unknown as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Invalid or unsupported zip format');
    });

    const { res, storage, database } = await uploadWith(process.env.UPLOAD_KEY as string);

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Invalid zip file.' });
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(database.createRelease).not.toHaveBeenCalled();
  });

  it('should reject an unsafe runtimeVersion before touching storage', async () => {
    const { res } = await uploadWith(process.env.UPLOAD_KEY as string, 'm', '../x');

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Invalid runtimeVersion' });
    expect(AdmZip).not.toHaveBeenCalled();
    expect(StorageFactory.getStorage).not.toHaveBeenCalled();
    expect(DatabaseFactory.getDatabase).not.toHaveBeenCalled();
  });

  it('should answer 409 and write nothing when the release path is taken', async () => {
    const invalidate = jest.spyOn(UpdateHelper, 'invalidateLatest');
    jest.useFakeTimers().setSystemTime(new Date('2026-12-22T05:10:33Z'));
    let result: Awaited<ReturnType<typeof uploadWith>>;
    const fileExists = jest.fn().mockResolvedValue(true);
    try {
      result = await uploadWith(process.env.UPLOAD_KEY as string, 'm', '1.0.0', fileExists);
    } finally {
      jest.useRealTimers();
    }

    expect(fileExists).toHaveBeenCalledWith('updates/1.0.0/20261222051033.zip');
    expect(result.res._getStatusCode()).toBe(409);
    expect(JSON.parse(result.res._getData())).toEqual({
      error: 'A release with this timestamp already exists. Retry.',
    });
    expect(result.storage.uploadFile).not.toHaveBeenCalled();
    expect(result.database.createRelease).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each([
    ['a successful upload', () => String(process.env.UPLOAD_KEY), 200],
    ['a wrong upload key', () => 'wrong', 400],
  ])('should delete the parsed temp file after %s', async (_name, key, status) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-test-'));
    const filepath = path.join(directory, 'release.zip');
    fs.writeFileSync(filepath, 'zip');

    const { res } = await uploadWith(key(), 'm', '1.0.0', undefined, filepath);

    expect(res._getStatusCode()).toBe(status);
    expect(fs.existsSync(filepath)).toBe(false);
    fs.rmdirSync(directory);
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

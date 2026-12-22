import { createMocks } from 'node-mocks-http';

import { DatabaseFactory } from '../apiUtils/database/DatabaseFactory';
import { createSessionToken, SESSION_COOKIE_NAME } from '../apiUtils/helpers/AuthHelper';
import { ReleaseHelper } from '../apiUtils/helpers/ReleaseHelper';
import { UpdateHelper } from '../apiUtils/helpers/UpdateHelper';
import { ZipHelper } from '../apiUtils/helpers/ZipHelper';
import { StorageFactory } from '../apiUtils/storage/StorageFactory';
import rollbackHandler from '../pages/api/rollback';

jest.mock('../apiUtils/database/DatabaseFactory');
jest.mock('../apiUtils/storage/StorageFactory');
jest.mock('../apiUtils/helpers/ZipHelper');

describe('Rollback API', () => {
  const originalEnv = process.env;

  const buildAuthCookie = (): string =>
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(createSessionToken())}`;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      ADMIN_PASSWORD: 'admin-password',
      ADMIN_SESSION_SECRET: 'session-secret',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should return 405 for non-POST requests', async () => {
    const { req, res } = createMocks({ method: 'GET' });
    await rollbackHandler(req, res);
    expect(res._getStatusCode()).toBe(405);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should return 401 when no admin session cookie is provided', async () => {
    const { req, res } = createMocks({ method: 'POST', body: {} });
    await rollbackHandler(req, res);

    expect(res._getStatusCode()).toBe(401);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Unauthorized' });
  });

  it('should return 400 for missing required fields', async () => {
    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {},
    });
    await rollbackHandler(req, res);
    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toMatchSnapshot();
  });

  it('should handle rollback successfully', async () => {
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
      copyFile: jest.fn().mockResolvedValue(true),
    };

    const mockDatabase = {
      createRelease: jest.fn().mockResolvedValue(true),
    };

    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));

    Date.now = jest.fn(() => new Date('2020-05-13T12:33:37.000Z').getTime());

    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/old.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
      },
    });

    await rollbackHandler(req, res);
    expect(res._getStatusCode()).toBe(200);
    expect(res._getData()).toMatchSnapshot();
    expect(mockStorage.copyFile).toHaveBeenCalled();
    expect(mockDatabase.createRelease).toHaveBeenCalled();
  });

  it('should give the rolled back release its own update id', async () => {
    const metadata = Buffer.from('{"version":"1.0.0"}');
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(metadata);
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
      copyFile: jest.fn().mockResolvedValue(true),
    };
    const mockDatabase = { createRelease: jest.fn().mockResolvedValue(true) };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-22T05:10:33Z'));
      const { req, res } = createMocks({
        method: 'POST',
        headers: { cookie: buildAuthCookie() },
        body: {
          path: 'updates/1.0.0/20261201000000.zip',
          runtimeVersion: '1.0.0',
          commitHash: 'abc123',
        },
      });
      await rollbackHandler(req, res);
      expect(res._getStatusCode()).toBe(200);
    } finally {
      jest.useRealTimers();
    }

    expect(ZipHelper.getZipFromStorage).toHaveBeenCalledWith('updates/1.0.0/20261201000000');
    const [[release]] = mockDatabase.createRelease.mock.calls;
    expect(release.path).toBe('updates/1.0.0/20261222051033.zip');
    expect(release.updateId).toBe(ReleaseHelper.updateId(metadata, '20261222051033'));
    expect(release.updateId).not.toBe(ReleaseHelper.updateId(metadata, '20261201000000'));
  });

  it('should mark the release as a rollback of its source', async () => {
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));
    (StorageFactory.getStorage as jest.Mock).mockReturnValue({
      fileExists: jest.fn().mockResolvedValue(false),
      copyFile: jest.fn(),
    });
    const mockDatabase = { createRelease: jest.fn().mockResolvedValue(true) };
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/20261201000000.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
        commitMessage: 'fix login',
      },
    });
    await rollbackHandler(req, res);

    expect(mockDatabase.createRelease.mock.calls[0][0].commitMessage).toBe(
      'rollback to 20261201000000: fix login'
    );
  });

  it('should cut a commit message to 255 characters', async () => {
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));
    (StorageFactory.getStorage as jest.Mock).mockReturnValue({
      fileExists: jest.fn().mockResolvedValue(false),
      copyFile: jest.fn(),
    });
    const mockDatabase = { createRelease: jest.fn().mockResolvedValue(true) };
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/20261201000000.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
        commitMessage: 'm'.repeat(300),
      },
    });
    await rollbackHandler(req, res);

    expect(res._getStatusCode()).toBe(200);
    const [[{ commitMessage }]] = mockDatabase.createRelease.mock.calls;
    expect(commitMessage).toHaveLength(255);
    expect(commitMessage.startsWith('rollback to 20261201000000: mmm')).toBe(true);
  });

  it.each([undefined, 123, ''])(
    'should record a default commit message for %p',
    async (commitMessage) => {
      (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));
      (StorageFactory.getStorage as jest.Mock).mockReturnValue({
        fileExists: jest.fn().mockResolvedValue(false),
        copyFile: jest.fn(),
      });
      const mockDatabase = { createRelease: jest.fn().mockResolvedValue(true) };
      (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);

      const { req, res } = createMocks({
        method: 'POST',
        headers: { cookie: buildAuthCookie() },
        body: {
          path: 'updates/1.0.0/20261201000000.zip',
          runtimeVersion: '1.0.0',
          commitHash: 'abc123',
          commitMessage,
        },
      });
      await rollbackHandler(req, res);

      expect(res._getStatusCode()).toBe(200);
      expect(mockDatabase.createRelease.mock.calls[0][0].commitMessage).toBe(
        'rollback to 20261201000000: No message provided'
      );
    }
  );

  it('should invalidate the latest release cache once the zip is copied', async () => {
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));
    const mockStorage = {
      fileExists: jest.fn().mockResolvedValue(false),
      copyFile: jest.fn().mockResolvedValue(true),
    };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue({
      createRelease: jest.fn().mockRejectedValue(new Error('db down')),
    });
    const invalidate = jest.spyOn(UpdateHelper, 'invalidateLatest');
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});

    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/20261201000000.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
      },
    });
    await rollbackHandler(req, res);

    // The copy is already the latest in storage, even though the database insert failed.
    expect(res._getStatusCode()).toBe(500);
    expect(invalidate).toHaveBeenCalledWith('1.0.0');
    expect(mockStorage.copyFile.mock.invocationCallOrder[0]).toBeLessThan(
      invalidate.mock.invocationCallOrder[0]
    );
  });

  it('should not release a rollback source whose metadata cannot be read', async () => {
    (ZipHelper.getFileFromZip as jest.Mock).mockRejectedValue(new Error('File not found in zip'));
    const mockStorage = { fileExists: jest.fn().mockResolvedValue(false), copyFile: jest.fn() };
    const mockDatabase = { createRelease: jest.fn() };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});

    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/20261201000000.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
      },
    });
    await rollbackHandler(req, res);

    expect(res._getStatusCode()).toBe(500);
    expect(mockStorage.copyFile).not.toHaveBeenCalled();
    expect(mockDatabase.createRelease).not.toHaveBeenCalled();
  });

  it.each(['../x', ['1.0.0']])('should reject runtimeVersion %p', async (runtimeVersion) => {
    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: { path: 'updates/1.0.0/20261201000000.zip', runtimeVersion, commitHash: 'abc123' },
    });
    await rollbackHandler(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect(JSON.parse(res._getData())).toEqual({ error: 'Invalid runtimeVersion' });
    expect(ZipHelper.getZipFromStorage).not.toHaveBeenCalled();
    expect(StorageFactory.getStorage).not.toHaveBeenCalled();
    expect(DatabaseFactory.getDatabase).not.toHaveBeenCalled();
  });

  it('should answer 409 and write nothing when the release path is taken', async () => {
    (ZipHelper.getFileFromZip as jest.Mock).mockResolvedValue(Buffer.from('{}'));
    const mockStorage = { fileExists: jest.fn().mockResolvedValue(true), copyFile: jest.fn() };
    const mockDatabase = { createRelease: jest.fn() };
    (StorageFactory.getStorage as jest.Mock).mockReturnValue(mockStorage);
    (DatabaseFactory.getDatabase as jest.Mock).mockReturnValue(mockDatabase);
    const invalidate = jest.spyOn(UpdateHelper, 'invalidateLatest');

    jest.useFakeTimers().setSystemTime(new Date('2026-12-22T05:10:33Z'));
    const { req, res } = createMocks({
      method: 'POST',
      headers: { cookie: buildAuthCookie() },
      body: {
        path: 'updates/1.0.0/20261201000000.zip',
        runtimeVersion: '1.0.0',
        commitHash: 'abc123',
      },
    });
    try {
      await rollbackHandler(req, res);
    } finally {
      jest.useRealTimers();
    }

    expect(mockStorage.fileExists).toHaveBeenCalledWith('updates/1.0.0/20261222051033.zip');
    expect(res._getStatusCode()).toBe(409);
    expect(JSON.parse(res._getData())).toEqual({
      error: 'A release with this timestamp already exists. Retry.',
    });
    expect(mockStorage.copyFile).not.toHaveBeenCalled();
    expect(mockDatabase.createRelease).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});

import { Pool } from 'pg';

import { DatabaseFactory } from '../apiUtils/database/DatabaseFactory';

const mockQuery = jest.fn();
const mockOn = jest.fn();

jest.mock('pg', () => ({
  Pool: jest.fn(() => ({ query: mockQuery, on: mockOn })),
}));

const sqls = (): string[] => mockQuery.mock.calls.map(([sql]) => sql);
const schemaQueries = () =>
  sqls().filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS releases'));
const alters = () => sqls().filter((sql) => sql.includes('ALTER TABLE'));

// Answers the column check the way a database with or without update_id does.
const answer = (hasColumn: boolean) => async (sql: string) => ({
  rows: hasColumn && sql.includes('information_schema.columns') ? [{}] : [],
});

describe('PostgresDatabase', () => {
  const originalType = process.env.DB_TYPE;

  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockReset().mockImplementation(answer(true));
    DatabaseFactory.resetForTest();
    process.env.DB_TYPE = 'postgres';
  });

  afterAll(() => {
    process.env.DB_TYPE = originalType;
  });

  it('shares one limited pool per process', () => {
    expect(DatabaseFactory.getDatabase()).toBe(DatabaseFactory.getDatabase());

    expect(Pool).toHaveBeenCalledTimes(1);
    expect(Pool).toHaveBeenCalledWith(
      expect.objectContaining({
        max: 5,
        connectionTimeoutMillis: 2000,
        statement_timeout: 3000,
        query_timeout: 4000,
      })
    );
    // Without a listener a dropped idle connection ends the process.
    expect(mockOn).toHaveBeenCalledWith('error', expect.any(Function));
    // The schema waits for the first use, so /api/health and boot stay free of the database.
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('ensures the schema once, before the first query, also for concurrent calls', async () => {
    const database = DatabaseFactory.getDatabase();

    await Promise.all([database.listReleases(), database.getTrackingCountsPerRelease()]);
    await database.getRelease('id');

    expect(schemaQueries()).toHaveLength(1);
    expect(sqls()[0]).toBe(schemaQueries()[0]);
    expect(sqls()[0]).toContain('CREATE TABLE IF NOT EXISTS releases_tracking');
    expect(sqls()[0].match(/CREATE INDEX IF NOT EXISTS/g)).toHaveLength(2);
    // Schema, column check and the three queries.
    expect(mockQuery).toHaveBeenCalledTimes(5);
  });

  it('leaves the table alone when update_id is already there', async () => {
    await DatabaseFactory.getDatabase().listReleases();

    expect(sqls()[1]).toContain("column_name = 'update_id'");
    expect(alters()).toHaveLength(0);
  });

  it('adds update_id when the column is missing, before the first query', async () => {
    mockQuery.mockImplementation(answer(false));

    await DatabaseFactory.getDatabase().listReleases();

    expect(sqls()[2]).toContain('ADD COLUMN IF NOT EXISTS update_id');
    expect(mockQuery).toHaveBeenCalledTimes(4);
  });

  it('retries the column step after it times out', async () => {
    mockQuery
      .mockImplementationOnce(answer(false))
      .mockImplementationOnce(answer(false))
      .mockRejectedValueOnce(new Error('statement timeout'))
      .mockImplementation(answer(false));
    const database = DatabaseFactory.getDatabase();

    await expect(database.listReleases()).rejects.toThrow('statement timeout');
    await expect(database.listReleases()).resolves.toEqual([]);

    expect(alters()).toHaveLength(2);
  });

  it('retries the schema on the next call after a failure', async () => {
    mockQuery.mockRejectedValueOnce(new Error('connect timeout'));
    const database = DatabaseFactory.getDatabase();

    await expect(database.listReleases()).rejects.toThrow('connect timeout');
    await expect(database.listReleases()).resolves.toEqual([]);

    expect(schemaQueries()).toHaveLength(2);
  });

  it('reads update_id wherever a release is read', async () => {
    const database = DatabaseFactory.getDatabase();

    await database.getLatestReleaseRecordForRuntimeVersion('1.0.0');
    await database.getReleaseByPath('updates/1.0.0/a.zip');
    await database.getRelease('id');
    await database.listReleases();

    const selects = sqls().slice(2);
    expect(selects).toHaveLength(4);
    selects.forEach((sql) => expect(sql).toContain('update_id as "updateId"'));
  });
});

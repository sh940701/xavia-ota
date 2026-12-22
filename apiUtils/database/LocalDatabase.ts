import { Pool } from 'pg';

import { getLogger } from '../logger';

import { DatabaseInterface, Release, ReleaseTrackingCount, Tracking, TrackingMetrics } from './DatabaseInterface';
import { Tables } from './DatabaseFactory';

const logger = getLogger('postgres');

// Same definitions as containers/database/schema/*.sql, safe to run on every start.
const schemaQuery = () => `
  CREATE TABLE IF NOT EXISTS ${Tables.RELEASES} (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    runtime_version VARCHAR(255) NOT NULL,
    path VARCHAR(255) NOT NULL,
    timestamp TIMESTAMP NOT NULL,
    commit_hash VARCHAR(255) NOT NULL,
    commit_message VARCHAR(255) NOT NULL,
    update_id VARCHAR(255)
  );
  CREATE TABLE IF NOT EXISTS ${Tables.RELEASES_TRACKING} (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id UUID NOT NULL REFERENCES ${Tables.RELEASES}(id),
    download_timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    platform VARCHAR(50) NOT NULL,
    CONSTRAINT fk_release
      FOREIGN KEY(release_id)
      REFERENCES ${Tables.RELEASES}(id)
      ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_tracking_release_id ON ${Tables.RELEASES_TRACKING}(release_id);
  CREATE INDEX IF NOT EXISTS idx_tracking_platform ON ${Tables.RELEASES_TRACKING}(platform);
`;

export class PostgresDatabase implements DatabaseInterface {
  private pool: Pool;
  private schema: Promise<unknown> | null = null;

  constructor() {
    this.pool = new Pool({
      user: process.env.POSTGRES_USER,
      password: process.env.POSTGRES_PASSWORD,
      database: process.env.POSTGRES_DB,
      host: process.env.POSTGRES_HOST,
      port: parseInt(process.env.POSTGRES_PORT ?? '5432', 10),
      max: 5,
      connectionTimeoutMillis: 2000,
      // The server cancels a statement stuck on a lock; query_timeout covers a frozen server.
      statement_timeout: 3000,
      query_timeout: 4000,
    });
    // An idle connection that drops emits 'error'; unhandled, it ends the process.
    this.pool.on('error', (error) => logger.error(error));
  }

  private async ensureSchema(): Promise<void> {
    // One statement string, so Postgres applies it in one transaction.
    await this.pool.query(schemaQuery());

    // For tables created before update_id existed. ALTER takes an exclusive lock even when
    // there is nothing to add, so it runs only when the column is missing.
    const { rows } = await this.pool.query(`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = '${Tables.RELEASES}' AND column_name = 'update_id'
    `);
    if (rows.length === 0) {
      await this.pool.query(
        `ALTER TABLE ${Tables.RELEASES} ADD COLUMN IF NOT EXISTS update_id VARCHAR(255)`
      );
    }
  }

  private async query(text: string, values?: unknown[]) {
    this.schema ??= this.ensureSchema().catch((error) => {
      this.schema = null;
      throw error;
    });
    await this.schema;
    return this.pool.query(text, values);
  }

  async getLatestReleaseRecordForRuntimeVersion(runtimeVersion: string): Promise<Release | null> {
    const query = `
      SELECT id, runtime_version as "runtimeVersion", path, timestamp, commit_hash as "commitHash", update_id as "updateId"
      FROM ${Tables.RELEASES} WHERE runtime_version = $1
      ORDER BY timestamp DESC
      LIMIT 1
    `;

    const { rows } = await this.query(query, [runtimeVersion]);
    return rows[0] || null;
  }
  async getReleaseByPath(path: string): Promise<Release | null> {
    const query = `
      SELECT id, runtime_version as "runtimeVersion", path, timestamp, commit_hash as "commitHash", update_id as "updateId"
      FROM ${Tables.RELEASES} WHERE path = $1
    `;
    const { rows } = await this.query(query, [path]);
    return rows[0] || null;
  }

  async createTracking(tracking: Omit<Tracking, 'id'>): Promise<Tracking> {
    const query = `
      INSERT INTO ${Tables.RELEASES_TRACKING} (release_id, platform)
      VALUES ($1, $2)
      RETURNING id, release_id as "releaseId", download_timestamp as "downloadTimestamp", platform
    `;
    const values = [tracking.releaseId, tracking.platform];
    const { rows } = await this.query(query, values);
    return rows[0];
  }

  async getReleaseTrackingMetrics(releaseId: string): Promise<TrackingMetrics[]> {
    const query = `
      SELECT platform, COUNT(*) as count
      FROM ${Tables.RELEASES_TRACKING}
      WHERE release_id = $1
      GROUP BY platform
    `;
    const { rows } = await this.query(query, [releaseId]);
    return rows.map((row) => ({
      platform: row.platform,
      count: Number(row.count),
    }));
  }

  async getReleaseTrackingMetricsForAllReleases(): Promise<TrackingMetrics[]> {
    const query = `
      SELECT platform, COUNT(*) as count
      FROM ${Tables.RELEASES_TRACKING}
      GROUP BY platform
    `;
    const { rows } = await this.query(query);
    return rows.map((row) => ({
      platform: row.platform,
      count: Number(row.count),
    }));
  }

  async getTrackingCountsPerRelease(): Promise<ReleaseTrackingCount[]> {
    const query = `
      SELECT release_id as "releaseId", platform, COUNT(*) as count
      FROM ${Tables.RELEASES_TRACKING}
      GROUP BY release_id, platform
    `;
    const { rows } = await this.query(query);
    return rows.map((row) => ({
      releaseId: row.releaseId,
      platform: row.platform,
      count: Number(row.count),
    }));
  }

  async createRelease(release: Omit<Release, 'id'>): Promise<Release> {
    const query = `
      INSERT INTO ${Tables.RELEASES} (runtime_version, path, timestamp, commit_hash, commit_message, update_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, runtime_version as "runtimeVersion", path, timestamp, commit_hash as "commitHash", update_id as "updateId"
    `;

    const values = [
      release.runtimeVersion,
      release.path,
      release.timestamp,
      release.commitHash,
      release.commitMessage,
      release.updateId,
    ];
    const { rows } = await this.query(query, values);
    return rows[0];
  }

  async getRelease(id: string): Promise<Release | null> {
    const query = `
      SELECT id, runtime_version as "runtimeVersion", path, timestamp, commit_hash as "commitHash", update_id as "updateId"
      FROM ${Tables.RELEASES} WHERE id = $1
    `;

    const { rows } = await this.query(query, [id]);
    return rows[0] || null;
  }

  async listReleases(): Promise<Release[]> {
    const query = `
      SELECT id, runtime_version as "runtimeVersion", path, timestamp, commit_hash as "commitHash", commit_message as "commitMessage", update_id as "updateId"
      FROM ${Tables.RELEASES}
      ORDER BY timestamp DESC
    `;

    const { rows } = await this.query(query);
    return rows;
  }
}

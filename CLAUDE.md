# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Xavia OTA is a self-hosted Over-The-Air updates server for Expo/React Native apps. It implements the expo-updates protocol, serving update manifests and assets to mobile clients. Built with Next.js 15+ and TypeScript.

## Development Commands

```bash
npm run dev          # Start dev server (spins up Postgres via Docker, runs on port 3001)
npm run build        # Next.js production build
npm run start        # Production server
npm run lint         # ESLint on apiUtils/ and pages/
npm run test         # Jest tests (all)
npx jest __tests__/<file>.test.ts  # Run a single test file
```

Development requires Docker running (for the PostgreSQL container). The `npm run dev` command uses `scripts/dev/Makefile` which starts a Postgres container and waits for it to be healthy before launching Next.js.

## Architecture

### API Routes (`pages/api/`)

| Route | Purpose |
|-------|---------|
| `manifest` | Core endpoint - serves expo-updates protocol manifests with code signing |
| `assets` | Serves individual assets extracted from update zip bundles |
| `upload` | Receives new update bundles (protected by UPLOAD_KEY) |
| `releases` | Lists all releases with metadata |
| `release-detail` | What one release zip holds per platform (bundle file, sizes, asset count) and whether each bundle differs from the release before. Reads the zip outside `ZipHelper`'s cache and keeps only the summary |
| `rollback` | Creates rollback by copying a previous release with new timestamp |
| `rollback-platform` | Rolls one platform back: publishes a new zip with that platform's files from an earlier release and the other platform's files from the live one |
| `login` | Password auth against ADMIN_PASSWORD env var |
| `logout` | Clears the admin session cookie |
| `tracking/all` | Aggregated download metrics |
| `tracking/[release_id]` | Per-release download metrics |
| `health` | Liveness for the MIG/LB health check (no storage/DB dependency) |

### Core Abstractions (`apiUtils/`)

**Database layer** (`apiUtils/database/`): `DatabaseInterface` with implementations selected by `DB_TYPE` env var via `DatabaseFactory` (singleton). Currently supports PostgreSQL (`LocalDatabase.ts`) and Supabase (`SupabaseDatabase.ts`).

**Storage layer** (`apiUtils/storage/`): `StorageInterface` with implementations selected by `BLOB_STORAGE_TYPE` env var via `StorageFactory`. Supports: `local` (filesystem), `supabase`, `gcs` (Google Cloud Storage).

**Helpers** (`apiUtils/helpers/`):
- `UpdateHelper` - Resolves latest update paths, builds manifests, handles rollback/no-update directives
- `ZipHelper` - Caches and extracts zip files (LRU of `ZIP_CACHE_MAX` release zips, no TTL)
- `ConfigHelper` - Extracts expo config from zip bundles
- `HashHelper` - SHA256/MD5 hashing, RSA-SHA256 signing, UUID conversion
- `DictionaryHelper` - Structured headers dictionary conversion

### Frontend (`pages/` + `components/`)

- `/` - Login page (password checked against ADMIN_PASSWORD env var)
- `/dashboard` - "Live now" table (the release each app version is served, with what changed per platform), a short explanation of where updates go, totals, and a read-only "Server settings" card (host, storage, database, signing on/off with the public key fingerprint: first 16 hex of the SHA-256 of the SPKI DER, the value `openssl pkey -pubin -outform DER | shasum -a 256` gives for the app's certificate).
- `/releases` - Release history per app version (runtime), newest first. "Live" is the latest stamp of each runtime (the rule the manifest uses); Rollback is hidden there. The platform cell says per platform what the release carries and how often it was sent; the commit is under the release name and the zip size in the Details row, which calls `release-detail`. The tables must fit a 1440px window without a horizontal scroll. The short id under the release name is the first 8 characters of the id devices report; see "Upgrading an existing deployment" for older rows.

**Language**: Korean by default, English when the `xavia_lang=en` cookie is set (the sidebar switch sets it and reloads). All UI text is in `components/i18n.tsx`, one flat dictionary per language; a test keeps the two key sets and their placeholders equal. Every page's `getServerSideProps` returns `pageInfoProps(context)` (language, host), which `_app.tsx` puts in `PageContext`; read it with `usePage()`. API error strings stay English and are mapped to dictionary keys in the UI.

**What a row says about platforms** comes from the stored commit message, not from the zip (`apiUtils/helpers/releaseInfo.ts`, browser-safe): the rollback route writes `rollback to <stamp>: `, and the app's publish script writes `[<P> only, <O> <- <stamp>] ` for a one-platform publish. The platform rollback route writes the second in front of the first (`[<P> only, <O> <- <live>] rollback to <source>: `); a one-platform prefix outside a rollback prefix is how the parser tells it from a whole rollback of a one-platform release. Keep these formats and the parser in step.

**Sidebar badge**: "development server" when the HOST name has a `dev` label (`ota-dev.…`, `dev.…`) or is localhost, otherwise "production server".

Auth is a server-side HMAC-signed session cookie (`xavia_admin_session`, `apiUtils/helpers/AuthHelper.ts`): `/api/login` sets it, `/api/logout` clears it, admin APIs (`releases`, `release-detail`, `rollback`, `rollback-platform`, `tracking/*`) call `requireAdminApiAuth`, and the `dashboard`/`releases` pages use `requireAdminPageAuth`. Signing secret: `ADMIN_SESSION_SECRET` (falls back to `ADMIN_PASSWORD`). `ProtectedRoute` is a pass-through.

### Database Schema

Two tables in PostgreSQL (`containers/database/schema/`):
- `releases` - id (UUID), runtime_version, path, timestamp, commit_hash, commit_message, update_id
- `releases_tracking` - id (UUID), release_id (FK), download_timestamp, platform

### Update Flow

1. Client sends GET to `/api/manifest` with runtime version, platform, and protocol version headers
2. Server finds latest release zip in `updates/{runtimeVersion}/` storage directory
3. Extracts `metadata.json` from zip, builds manifest with signed asset URLs
4. Client fetches assets from `/api/assets`
5. Downloads tracked in `releases_tracking` table

## Environment Variables

Key env vars (see `.env.example` for full list):
- `HOST` - Server URL (prod: `https://ota.fitters-log.com`)
- `PORT` - Internal listen port (prod container: `3000`, mapped to host `3001` in the MIG)
- `BLOB_STORAGE_TYPE` - `local` | `supabase` | `gcs` (prod: `gcs`; the S3 adapter was removed 2026-10-15)
- `DB_TYPE` - `postgres` | `supabase` (prod: `supabase`)
- `GCP_BUCKET_NAME` - GCS bucket name (required when `BLOB_STORAGE_TYPE=gcs`)
- `SUPABASE_URL` / `SUPABASE_API_KEY` - Supabase connection (required when `DB_TYPE=supabase`)
- `ADMIN_PASSWORD` - Dashboard login password
- `UPLOAD_KEY` - Required in upload requests for auth
- `PRIVATE_KEY_BASE_64` - RSA private key for manifest code signing
- `POSTGRES_*` - PostgreSQL connection (USER, PASSWORD, DB, HOST, PORT) — only when `DB_TYPE=postgres` (e.g. local dev)

> For the fitters-log production deployment, these are set by the GCP MIG cloud-init + Secret Manager — see "Deployment (fitters-log / GCP)".

## Testing

Jest 27 with `next/jest`. Test files in `__tests__/`. Environment setup in `.jest/setEnvVars.js` sets HOSTNAME, DB_TYPE=postgres, UPLOAD_KEY. Tests mock the helper/storage/database layers.

## Docker

- **Dev DB**: `containers/database/docker-compose.yml` - PostgreSQL 14 with schema auto-init
- **`dockerfile`**: Multi-stage Node 22-alpine build with standalone output; `npm ci` in the builder, the runner runs as the `node` user and listens on `0.0.0.0:3000` (`EXPOSE 3000`, `CMD ["node", "server.js"]`)

## Deployment (fitters-log / GCP)

> **Source of truth for the deployed config: `fitters-log-infra-gcp/modules/mig/cloud-init.yaml.tftpl`.** AWS is fully decommissioned (the `docs/aws-deployment-guide.md` and `docs/XAVIA_OTA_COMPUTE_SETUP*.md` guides are archived under `docs/archive/`).

- **Image build**: `cloudbuild.yaml` builds `linux/amd64` and pushes to Artifact Registry `asia-northeast3-docker.pkg.dev/syeong-root/fitters-log-containers/ota:{SHORT_SHA,latest}` (region `asia-northeast3`).
- **Manual deploy only**: there is **no Cloud Build trigger** for this repo (the api/landing/admin repos auto-deploy on push to `main`; OTA does not). Build and ship with `gcloud builds submit --config=cloudbuild.yaml .`. The build's `roll-mig` step rolling-replaces the `fitters-log-api-mig` MIG (`--max-surge=1 --max-unavailable=0`) and `wait-stable` blocks until the MIG is healthy.
- **Runtime host**: the OTA container runs **inside the shared `fitters-log-api-mig` MIG VM** (the same VM as the Go API), launched by the VM's cloud-init systemd unit `fitters-log-ota.service`. No SSH, no EC2. Port mapping is `-p 3001:3000`: container listens on internal `3000`, exposed on **host port 3001** (the Go API takes host port 3000).
- **Runtime env (set by cloud-init)**: `BLOB_STORAGE_TYPE=gcs`, `DB_TYPE=supabase`, `PORT=3000`, `GCP_BUCKET_NAME=<ota-assets bucket>`, `HOST=https://ota.fitters-log.com`. Secrets are mounted from GCP Secret Manager: `ota-upload-key` (`UPLOAD_KEY`), `ota-private-key-base64` (`PRIVATE_KEY_BASE_64`), `ota-admin-password` (`ADMIN_PASSWORD`), `ota-admin-session-secret` (`ADMIN_SESSION_SECRET`), `ota-supabase-url` (`SUPABASE_URL`), `ota-supabase-api-key` (`SUPABASE_API_KEY`).
- **Health check**: the GCP MIG/LB health check hits `GET /api/health` (see `pages/api/health.ts`) on **host port 3001** and expects a `2xx` with no storage/DB dependency.
- **Storage backend**: GCS via `apiUtils/storage/GCSStorage.ts`, which requires `GCP_BUCKET_NAME`. **Database backend**: Supabase via `apiUtils/database/SupabaseDatabase.ts` (`SUPABASE_URL` + `SUPABASE_API_KEY`).
- **`dev` tier is LIVE**: `ota-dev.fitters-log.com` runs on the dev MIG (infra-gcp `dev` workspace); prod = `ota.fitters-log.com`.
- **Publishing OTA updates** (from `fitters-log-app`): `./scripts/publish-ota.sh` HTTPS-POSTs the bundle to `/api/upload`, authenticated by `UPLOAD_KEY` (must match the `ota-upload-key` secret). DB caps `commit_message` at `varchar(255)`.

## Deployment (Syeong / GCP)

A second, planned deployment of the same image: GCS storage and Postgres (Cloud SQL), one project per `<env>` (`dev`, `prod`). The infrastructure belongs in `syeong-infra-gcp`; hosts and resource names below come from the design spec.

### Environment

- `HOST` - `https://ota.syeong.com` (prod), `https://ota-dev.syeong.com` (dev)
- `BLOB_STORAGE_TYPE=gcs`, `GCP_BUCKET_NAME`
- `DB_TYPE=postgres`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_HOST`, `POSTGRES_PORT`
- `UPLOAD_KEY`, `PRIVATE_KEY_BASE_64`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`
- `NODE_ENV=production`
- Optional: `ZIP_CACHE_MAX`, `KEEP_ALIVE_TIMEOUT` (see "Server behavior")

### Build and roll out

```bash
IMG=us-central1-docker.pkg.dev/syeong-<env>/syeong-ota-<env>/ota   # once per machine: gcloud auth configure-docker us-central1-docker.pkg.dev
docker build --platform=linux/amd64 -f dockerfile -t "${IMG}:$(git rev-parse --short HEAD)" -t "${IMG}:latest" .
docker push "${IMG}:$(git rev-parse --short HEAD)" && docker push "${IMG}:latest"
gcloud compute instance-groups managed rolling-action replace syeong-ota-mig-<env> --region=us-central1 --project=syeong-<env> --max-surge=1 --max-unavailable=0
```

`gcloud builds submit` with `cloudbuild.yaml` and Syeong substitutions does not work in the Syeong projects yet (dev, 2026-12-22): the build runs as the Compute Engine default service account, which cannot read the source bucket. It needs a dedicated build service account in `syeong-infra-gcp` first.

Deploying this version to an existing server (fitters-log included) changes the latest release's update id once; see "Upgrading an existing deployment".

## Server behavior

### Releases and updates

- A release is one zip, `updates/<runtimeVersion>/<stamp>.zip`; the stamp is the UTC upload (or rollback) time, `YYYYMMDDHHmmss`.
- The manifest `createdAt` is the stamp in ISO form, so the same release always answers the same value.
- The update id is `sha256(metadata.json bytes + "\n" + stamp)` formatted as a UUID. Uploading the same bundle again, or rolling back to it, gives a new id.
- `runtimeVersion` must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
- Manifest asset URLs carry `release=<stamp>` and are served from that zip with `Cache-Control: public, max-age=31536000, immutable`. A URL without `release` is served from the latest zip, without that header. A `release` that is not 14 digits gets 400.
- Manifests are sent with `cache-control: private, max-age=0`.

### Upload answers (`POST /api/upload`)

- 400: missing field, wrong upload key, invalid `runtimeVersion`, not a zip, no readable `metadata.json`, no `ios` or no `android` bundle in `fileMetadata`, or no `expoconfig.json` or listed bundle file in the zip. Nothing is stored. An upload must contain both platforms.
- 409: a release with the same second already exists; retry. This is check-then-write, so two requests in the same second can still both pass. `POST /api/rollback` answers 409 the same way.
- `POST /api/rollback-platform` (`{runtimeVersion, release, platform}`, admin session) composes the zip in the server (`apiUtils/helpers/PlatformRollback.ts`) the way the app's publish script does for `--platform`: only the files the two platforms point at, `metadata.json` and `expoconfig.json` from the release rolled back to (the side that changes). It stores `[<P> only, <O> <- <live stamp>] rollback to <source stamp>: <source's own message>`.
  - 409 means nothing was written: the release is the live one or unknown, has no database row, that platform already serves the same bundle, another release went live while it composed, or another compose is running (one at a time per process).
  - Before it writes, it reads every file of both platforms back out of the new zip and compares it with the checksum of its source. A damaged source file answers 500 and writes nothing.
  - 500 after the zip was stored (the database insert failed, or the upload ended after its 120 s deadline) leaves a live release without a row, as upload does. Check the list before a retry: once the zip is stored, a retry answers 409, because that platform already serves the bundle. An upload that ends after its deadline still drops the remembered latest release in this process.
  - A source zip that was damaged and then repaired under the same path stays damaged in this process's zip cache until it is evicted or the server restarts.
  - An upload that took its stamp before the rollback's check but finishes storing after it is hidden by the rollback, which carries the older bundle of the other platform. Publish that upload again.
  - The other platform gets a new update id for the bundle it already has. A binary of that platform built after that bundle was first published takes it (older JavaScript than its own).
- A commit message longer than 255 characters is cut to 255, not rejected. `rollback` stores `rollback to <source stamp>: <message>`, cut to 255 including the prefix.
- 500 after the zip was stored (for example the database insert failed) leaves the zip in storage. Devices are still offered the stored zip, because it is newer than the latest recorded release (another instance can lag by up to 10 s, or longer while its storage listing fails or hangs), but its downloads are not tracked. Upload again.

### Caches

All caches are per process.

- `ZIP_CACHE_MAX` (default 8; values below 1 or non-numbers mean 8) is the number of whole release zips kept in memory. A large app's zip can be about 50 MB (Syeong's release zip for runtime 2.8.2, ios + android, measured 51,455,994 bytes with `yarn ota:publish prod --dry-run` on 2026-12-22; the design spec's 24.4 MB was an earlier estimate), so plan for about `ZIP_CACHE_MAX` x zip size, plus the other two caches.
- Built manifests and gzipped launch bundles each keep up to `2 x ZIP_CACHE_MAX` entries. Only launch bundles are gzipped.
- The latest release per runtime is remembered for 10 seconds. Upload and rollback drop it at once in the process that handled them.
- After the 10 seconds, one storage listing per runtime refreshes it. Requests share a listing while it is younger than 2 s; after that the next one starts a new listing, so a stuck one is not shared for longer. A replaced listing that succeeds is still remembered, unless an upload or rollback happened since it started or a later-started one already answered. If the listing fails or takes more than 2 s, the last known answer (including "no release") is served; with none known, the request fails. Upload and rollback discard the known answer too, but only in the process that handled them. The known answer has no maximum age: another instance keeps serving the previous release (after a rollback, the bad one) until one of its listings succeeds or it restarts.
- GCS requests have a 30 s timeout per attempt, so a silent listing rejects after about 137 s (about 4 minutes if each response starts and then stalls). The timeout does not cover a download's body or uploads; a whole download is abandoned after 300 s.

### Behind a load balancer

`KEEP_ALIVE_TIMEOUT` (milliseconds) sets the server's HTTP keep-alive timeout. Google's load balancers keep idle backend connections for 600 seconds, so set it above `600000` (for example `620000`); otherwise the server can close a connection the load balancer is about to reuse.

### Postgres

- One pool per process: at most 5 connections, 2 s connect timeout, 3 s `statement_timeout`, 4 s client-side query timeout.
- The first query creates the two tables and indexes if missing, and runs `ALTER TABLE releases ADD COLUMN IF NOT EXISTS update_id` only when that column is missing. There is no manual schema step; a failure is retried by the next query.
- The database user must be able to create these tables, and must own them if they already exist (Postgres requires ownership for `CREATE INDEX IF NOT EXISTS` and `ALTER TABLE`).
- If the release lookup fails or takes more than 2 s, `/api/manifest` answers 500. The 2 s limit is the manifest's own; the pool timeouts above are longer for the dashboard's queries. `/api/health` does not touch the database, so it stays 200.

## Upgrading an existing deployment

1. Uploads must contain both `ios` and `android` bundles; check the publish script. Manifest, assets, upload and rollback all answer 400 for a `runtimeVersion` outside the pattern above, so an existing runtime with such a name stops getting updates. Check existing names first.
2. `createdAt` and the update id now come from the release stamp, so deploying this version changes the latest release's id once. This applies to fitters-log too.
3. Releases already in the database are not rewritten:
   - Rows from an older server's upload hold the old id (hash of `metadata.json` only). A device (protocol 1) reporting that id still gets `noUpdateAvailable` and does not download again, and so does one already holding the new id; other devices get the manifest with the new id. The dashboard's "Update ID" column shows the stored old id, so for these releases it does not match what devices report (fitters-log included).
   - Rows with a NULL `update_id` (written by an older server's rollback, or before the column existed, i.e. before commit ce693b1 of 2025-03-08) skip that shortcut. The server reads the zip and computes the new id, so a device holding the old id is sent the manifest. It does not download the release again: the old server's `createdAt` was the request time, later than the stamp, so the client declines the manifest and is sent it on each launch until the next publish. Content is unaffected.
4. Asset URLs from older manifests have no `release` and are still served from the latest zip.
5. Postgres only: the database user must own the existing tables, or every manifest request answers 500.
6. The container now runs as the `node` user (uid 1000). A mounted `local-releases` volume must be writable by it.

## Conventions

- UI uses Chakra UI v2 + Tailwind CSS (custom primary color `#5655D7`)
- Logging via Winston (`apiUtils/logger.ts`) with module-name prefixing
- Factory pattern for pluggable storage/database backends - add new implementations by implementing the interface and updating the factory
- Next.js Pages Router (not App Router)
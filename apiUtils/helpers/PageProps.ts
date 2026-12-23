import crypto from 'crypto';
import type { GetServerSidePropsContext } from 'next';

import { LANG_COOKIE, PageInfo, parseLang } from '../../components/i18n';
import { parseCookieHeader } from './AuthHelper';
import { ConfigHelper } from './ConfigHelper';
import { hostName } from './releaseInfo';

/** Props every page passes on: the viewer's language and the host this server is reached at. */
export function pageInfoProps(context: GetServerSidePropsContext): PageInfo {
  return {
    lang: parseLang(parseCookieHeader(context.req.headers.cookie)[LANG_COOKIE]),
    host: hostName(process.env.HOST),
  };
}

export interface ServerInfo {
  storage: string | null;
  database: string | null;
  /** First 16 hex characters of the SHA-256 of the signing public key. Null without a key. */
  signingKeyFingerprint: string | null;
}

/**
 * Settings the dashboard shows read-only. Nothing here is secret: the fingerprint is of the public
 * half, the same value `openssl pkey -pubin -outform DER | shasum -a 256` gives for the app's
 * certificate.
 */
export function serverInfo(): ServerInfo {
  let signingKeyFingerprint: string | null = null;
  try {
    const privateKey = ConfigHelper.getPrivateKey();
    if (privateKey) {
      const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
      signingKeyFingerprint = crypto
        .createHash('sha256')
        .update(publicKey)
        .digest('hex')
        .slice(0, 16);
    }
  } catch {
    // A key that cannot be parsed cannot sign either; the dashboard shows signing as off.
  }
  return {
    storage: process.env.BLOB_STORAGE_TYPE || null,
    database: process.env.DB_TYPE || null,
    signingKeyFingerprint,
  };
}

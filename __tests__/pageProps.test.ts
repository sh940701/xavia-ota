import crypto from 'crypto';
import type { GetServerSidePropsContext } from 'next';

import { pageInfoProps, serverInfo } from '../apiUtils/helpers/PageProps';
import { messages, translate } from '../components/i18n';

const contextWithCookie = (cookie?: string) =>
  ({ req: { headers: { cookie } } } as unknown as GetServerSidePropsContext);

describe('pageInfoProps', () => {
  const originalHost = process.env.HOST;

  afterAll(() => {
    process.env.HOST = originalHost;
  });

  it('is Korean unless the cookie asks for English', () => {
    process.env.HOST = 'https://ota.example.com';

    expect(pageInfoProps(contextWithCookie())).toEqual({ lang: 'ko', host: 'ota.example.com' });
    expect(pageInfoProps(contextWithCookie('xavia_lang=en; other=1')).lang).toBe('en');
    expect(pageInfoProps(contextWithCookie('xavia_lang=<script>')).lang).toBe('ko');
  });
});

describe('serverInfo', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  it('gives the fingerprint of the public key and nothing of the private key', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const expected = crypto
      .createHash('sha256')
      .update(publicKey.export({ type: 'spki', format: 'der' }))
      .digest('hex')
      .slice(0, 16);
    process.env = {
      ...originalEnv,
      PRIVATE_KEY_BASE_64: Buffer.from(pem).toString('base64'),
      BLOB_STORAGE_TYPE: 'gcs',
      DB_TYPE: 'postgres',
    };

    const info = serverInfo();

    expect(info).toEqual({ storage: 'gcs', database: 'postgres', signingKeyFingerprint: expected });
    expect(JSON.stringify(info)).not.toContain('PRIVATE');
  });

  it('shows signing as off without a key or with one that cannot be read', () => {
    process.env = { ...originalEnv, PRIVATE_KEY_BASE_64: '' };
    expect(serverInfo().signingKeyFingerprint).toBeNull();

    process.env = { ...originalEnv, PRIVATE_KEY_BASE_64: Buffer.from('nope').toString('base64') };
    expect(serverInfo().signingKeyFingerprint).toBeNull();
  });
});

describe('messages', () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

  it('has every key in both languages, with the same placeholders', () => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.ko).sort());
    for (const key of Object.keys(messages.ko) as (keyof typeof messages.ko)[]) {
      expect([key, placeholders(messages.en[key])]).toEqual([key, placeholders(messages.ko[key])]);
    }
  });

  it('fills placeholders and leaves an unknown one visible', () => {
    expect(translate('en', 'releases.count', { count: 3 })).toBe('3 releases');
    expect(translate('ko', 'release.appVersion')).toBe('앱 버전 {version}');
  });
});

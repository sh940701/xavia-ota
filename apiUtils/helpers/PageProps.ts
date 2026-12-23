import type { GetServerSidePropsContext } from 'next';

import { LANG_COOKIE, PageInfo, parseLang } from '../../components/i18n';
import { parseCookieHeader } from './AuthHelper';
import { hostName } from './releaseInfo';

/** Props every page passes on: the viewer's language and the host this server is reached at. */
export function pageInfoProps(context: GetServerSidePropsContext): PageInfo {
  return {
    lang: parseLang(parseCookieHeader(context.req.headers.cookie)[LANG_COOKIE]),
    host: hostName(process.env.HOST),
  };
}

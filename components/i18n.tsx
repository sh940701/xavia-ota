import { createContext, useContext } from 'react';

export type Lang = 'ko' | 'en';

export const LANG_COOKIE = 'xavia_lang';

// One flat dictionary per language. `{name}` is replaced by the value passed to t().
export const messages = {
  ko: {
    'nav.dashboard': '대시보드',
    'nav.releases': '릴리스',
    'nav.logout': '로그아웃',
    'nav.language': 'English',
    'env.dev': '개발 서버',
    'env.prod': '운영 서버',

    'login.title': '관리자 로그인',
    'login.subtitle': '비밀번호를 입력하세요',
    'login.password': '비밀번호',
    'login.submit': '로그인',
    'login.wrongPassword': '비밀번호가 맞지 않습니다',
    'login.failed': '로그인하지 못했습니다. 잠시 뒤 다시 시도하세요',

    'common.refresh': '새로고침',
    'common.loading': '불러오는 중입니다',
    'common.loadFailed': '목록을 불러오지 못했습니다. 새로고침해 보세요',
    'common.noMessage': '설명 없음',
    'common.cancel': '취소',

    'dashboard.title': '대시보드',
    'dashboard.subtitle': '앱 버전마다 지금 어떤 업데이트가 나가고 있는지 봅니다',
    'dashboard.live': '지금 배포 중',
    'dashboard.liveEmpty': '아직 발행한 릴리스가 없습니다',
    'dashboard.allReleases': '전체 릴리스 보기',
    'dashboard.totalReleases': '전체 릴리스',
    'dashboard.totalSent': '기기에 보낸 횟수',
    'dashboard.iosSent': 'iOS에 보낸 횟수',
    'dashboard.androidSent': 'Android에 보낸 횟수',
    'dashboard.howTitle': '업데이트가 가는 곳',
    'dashboard.howDev': '이 서버의 업데이트는 개발(dev) 빌드만 받습니다.',
    'dashboard.howProd': '이 서버의 업데이트는 운영(prod) 빌드가 받습니다.',
    'dashboard.howVersion':
      '업데이트는 발행한 코드와 앱 버전이 같은 앱만 받습니다. 대상 앱 버전은 발행할 때 정해지고, 이 화면에서는 바꿀 수 없습니다.',
    'dashboard.howNone':
      '릴리스가 없는 앱 버전은 스토어 빌드에 들어 있는 코드를 그대로 씁니다. 서버에 연결하지 못하면 마지막으로 받은 업데이트를 쓰고, 받은 적이 없으면 스토어 빌드의 코드를 씁니다.',
    'dashboard.howPlatform':
      '릴리스 하나에는 iOS와 Android 번들이 함께 들어 있습니다. 한 플랫폼만 발행하면 다른 쪽은 나가 있던 번들을 그대로 씁니다.',
    'dashboard.howRollback':
      '릴리스 화면에서 이전 릴리스로 롤백할 수 있습니다. iOS와 Android를 함께 되돌리거나 한 플랫폼만 되돌립니다.',
    'dashboard.howSent':
      '보낸 횟수는 서버가 기기에 그 릴리스를 받으라고 응답한 횟수입니다. 내려받기를 끝낸 횟수가 아니고, 한 기기가 여러 번 셀 수 있습니다.',

    'releases.title': '릴리스',
    'releases.subtitle': '앱 버전별 발행 이력입니다. 맨 위 릴리스가 지금 기기에 나갑니다',
    'releases.empty': '아직 발행한 릴리스가 없습니다',
    'releases.count': '릴리스 {count}개',

    'col.appVersion': '앱 버전',
    'col.release': '릴리스',
    'col.status': '상태',
    'col.message': '설명',
    'col.platforms': '플랫폼',
    'col.published': '발행 시각',
    'col.action': '롤백',

    'release.appVersion': '앱 버전 {version}',
    'release.updateId': '업데이트 ID',
    'release.stampHint': '릴리스 이름은 발행 시각(UTC)입니다',
    'status.live': '배포 중',
    'status.previous': '이전',
    'status.rollbackOf': '{stamp} 복사본',
    'status.platformRollbackOf': '{platform}만 {stamp} 복사본',
    'platform.built': '새 번들',
    'platform.carried': '{stamp} 그대로',
    'platform.copied': '{stamp} 복사본',
    'platform.sent': '보냄 {count}',

    'rollback.button': '이 릴리스로',
    'rollback.title': '이 릴리스로 롤백',
    'rollback.body':
      '앱 버전 {version} 앱이 다음 실행부터 이 릴리스를 받습니다. iOS와 Android가 함께 바뀝니다.',
    'rollback.note':
      '고른 릴리스를 복사해 새 릴리스로 발행합니다. 기존 릴리스는 지워지지 않습니다.',
    'rollback.target': '되돌릴 대상',
    'rollback.both': 'iOS와 Android 모두',
    'rollback.only': '{platform}만',
    'rollback.bodyOnly':
      '앱 버전 {version}의 {platform} 앱이 다음 실행부터 이 릴리스의 번들을 받습니다. {other} 앱은 지금 나가 있는 번들을 그대로 씁니다.',
    'rollback.noteOnly':
      '이 릴리스의 {platform} 번들과 지금 나가 있는 {other} 번들을 묶어 새 릴리스로 발행합니다. 기존 릴리스는 지워지지 않습니다. {other} 앱을 지금 나가 있는 번들이 처음 발행된 뒤에 다시 빌드해 배포했다면, 그 앱은 이 릴리스에 든 더 오래된 코드를 받습니다.',
    'rollback.refused':
      '롤백하지 않았습니다. 그 플랫폼이 이미 같은 번들을 쓰고 있거나, 방금 다른 릴리스가 발행됐거나, 다른 롤백이 진행 중입니다',
    'rollback.confirm': '롤백',
    'rollback.done': '롤백했습니다',
    'rollback.failed':
      '롤백 요청이 실패했습니다. 목록에서 배포 중인 릴리스를 확인한 뒤 다시 시도하세요',
    'rollback.for': '이 릴리스로 롤백: {stamp}',
    'detail.unknown': '{stamp} 릴리스와 비교하지 못했습니다',
    'common.copyFailed': '복사하지 못했습니다',

    'detail.show': '상세',
    'detail.hide': '닫기',
    'detail.loading': '릴리스 내용을 읽는 중입니다',
    'detail.failed': '릴리스 내용을 읽지 못했습니다. 닫았다가 다시 열어 보세요',
    'detail.appVersion': '번들에 적힌 앱 버전',
    'detail.bundle': 'JS 번들',
    'detail.assets': '에셋 {count}개',
    'detail.same': '{stamp} 릴리스와 같은 번들',
    'detail.changed': '{stamp} 릴리스와 다른 번들',
    'detail.first': '이 앱 버전의 첫 릴리스',
    'detail.missing': '번들 없음',
    'detail.updateId': '업데이트 ID',
    'detail.commit': '커밋',
    'detail.file': '저장 경로',
    'detail.size': '파일 크기',
    'common.copy': '복사',
    'common.copied': '복사했습니다',

    'server.title': '서버 설정',
    'server.host': '주소',
    'server.storage': '릴리스 저장소',
    'server.database': '기록 DB',
    'server.signing': '코드 서명',
    'server.signingOn': '켜짐',
    'server.signingOff': '꺼짐',
    'server.fingerprint': '공개키 지문 {fingerprint}',
    'server.note':
      '이 값은 서버를 배포할 때 정해지고, 이 화면에서는 바꿀 수 없습니다. 공개키 지문은 앱에 넣은 인증서의 것과 같아야 합니다.',
  },
  en: {
    'nav.dashboard': 'Dashboard',
    'nav.releases': 'Releases',
    'nav.logout': 'Log out',
    'nav.language': '한국어',
    'env.dev': 'Development server',
    'env.prod': 'Production server',

    'login.title': 'Admin sign-in',
    'login.subtitle': 'Enter your password',
    'login.password': 'Password',
    'login.submit': 'Sign in',
    'login.wrongPassword': 'That password is not correct',
    'login.failed': 'Could not sign in. Try again in a moment',

    'common.refresh': 'Refresh',
    'common.loading': 'Loading',
    'common.loadFailed': 'Could not load the list. Try refreshing',
    'common.noMessage': 'No message',
    'common.cancel': 'Cancel',

    'dashboard.title': 'Dashboard',
    'dashboard.subtitle': 'Which update each app version is getting right now',
    'dashboard.live': 'Live now',
    'dashboard.liveEmpty': 'No release has been published yet',
    'dashboard.allReleases': 'See all releases',
    'dashboard.totalReleases': 'All releases',
    'dashboard.totalSent': 'Times sent to devices',
    'dashboard.iosSent': 'Times sent to iOS',
    'dashboard.androidSent': 'Times sent to Android',
    'dashboard.howTitle': 'Where updates go',
    'dashboard.howDev': 'Only development (dev) builds get updates from this server.',
    'dashboard.howProd': 'Production (prod) builds get updates from this server.',
    'dashboard.howVersion':
      'An update reaches only apps whose app version matches the published code. The target app version is set when you publish and cannot be changed here.',
    'dashboard.howNone':
      'An app version with no release runs the code shipped in its store build. When the server cannot be reached, the app runs the last update it received, or the store build code if it never received one.',
    'dashboard.howPlatform':
      'One release holds both the iOS and the Android bundle. When you publish one platform, the other keeps the bundle that was already live.',
    'dashboard.howRollback':
      'On the Releases page you can roll back to an earlier release, for iOS and Android together or for one of them.',
    'dashboard.howSent':
      'Times sent counts how often the server told a device to take that release. It is not the number of finished downloads, and one device can count more than once.',

    'releases.title': 'Releases',
    'releases.subtitle': 'Publish history per app version. The top release is what devices get now',
    'releases.empty': 'No release has been published yet',
    'releases.count': '{count} releases',

    'col.appVersion': 'App version',
    'col.release': 'Release',
    'col.status': 'Status',
    'col.message': 'Message',
    'col.platforms': 'Platforms',
    'col.published': 'Published',
    'col.action': 'Rollback',

    'release.appVersion': 'App version {version}',
    'release.updateId': 'Update ID',
    'release.stampHint': 'A release is named by its publish time (UTC)',
    'status.live': 'Live',
    'status.previous': 'Earlier',
    'status.rollbackOf': 'Copy of {stamp}',
    'status.platformRollbackOf': '{platform} only: copy of {stamp}',
    'platform.built': 'New bundle',
    'platform.carried': 'Kept from {stamp}',
    'platform.copied': 'Copy of {stamp}',
    'platform.sent': 'Sent {count}',

    'rollback.button': 'Roll back to this',
    'rollback.title': 'Roll back to this release',
    'rollback.body':
      'Apps on app version {version} get this release from their next launch. iOS and Android change together.',
    'rollback.note':
      'The chosen release is copied and published as a new release. Existing releases are not deleted.',
    'rollback.target': 'What to roll back',
    'rollback.both': 'iOS and Android',
    'rollback.only': '{platform} only',
    'rollback.bodyOnly':
      '{platform} apps of app version {version} get the bundle of this release from their next launch. {other} apps keep the bundle that is live now.',
    'rollback.noteOnly':
      'The {platform} bundle of this release and the {other} bundle that is live now are published together as a new release. Existing releases are not deleted. If the {other} app was rebuilt and shipped after the live bundle was first published, that app gets the older code in this release.',
    'rollback.refused':
      'Not rolled back. That platform already serves the same bundle, another release has just been published, or another rollback is running',
    'rollback.confirm': 'Roll back',
    'rollback.done': 'Rolled back',
    'rollback.failed':
      'The rollback request failed. Check which release is live in the list, then try again',
    'rollback.for': 'Roll back to this release: {stamp}',
    'detail.unknown': 'Could not compare with release {stamp}',
    'common.copyFailed': 'Could not copy',

    'detail.show': 'Details',
    'detail.hide': 'Close',
    'detail.loading': 'Reading the release',
    'detail.failed': 'Could not read the release. Try opening it again',
    'detail.appVersion': 'App version written in the bundle',
    'detail.bundle': 'JS bundle',
    'detail.assets': '{count} assets',
    'detail.same': 'Same bundle as release {stamp}',
    'detail.changed': 'Different bundle from release {stamp}',
    'detail.first': 'First release of this app version',
    'detail.missing': 'No bundle',
    'detail.updateId': 'Update ID',
    'detail.commit': 'Commit',
    'detail.file': 'Stored at',
    'detail.size': 'File size',
    'common.copy': 'Copy',
    'common.copied': 'Copied',

    'server.title': 'Server settings',
    'server.host': 'Address',
    'server.storage': 'Release storage',
    'server.database': 'Record database',
    'server.signing': 'Code signing',
    'server.signingOn': 'On',
    'server.signingOff': 'Off',
    'server.fingerprint': 'Public key fingerprint {fingerprint}',
    'server.note':
      'These values are set when the server is deployed and cannot be changed here. The public key fingerprint must match the certificate built into the app.',
  },
};

export type MessageKey = keyof typeof messages.ko;

export function translate(
  lang: Lang,
  key: MessageKey,
  vars: Record<string, string | number> = {}
): string {
  return messages[lang][key].replace(/\{(\w+)\}/g, (placeholder, name) =>
    name in vars ? String(vars[name]) : placeholder
  );
}

export function parseLang(value: string | undefined): Lang {
  return value === 'en' ? 'en' : 'ko';
}

/** Set by every page's getServerSideProps, so the server and the browser render the same text. */
export interface PageInfo {
  lang: Lang;
  /** Host name this server is reached at, from the HOST setting. */
  host: string | null;
}

export const PageContext = createContext<PageInfo>({ lang: 'ko', host: null });

export function usePage() {
  const page = useContext(PageContext);
  return {
    ...page,
    t: (key: MessageKey, vars?: Record<string, string | number>) => translate(page.lang, key, vars),
  };
}

/**
 * Local time of the viewer, with the zone named: release names themselves are UTC.
 * The day and the time of day come apart, for a narrow table cell.
 */
export function formatDateAndTime(value: string | number | Date, lang: Lang): string[] {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return ['-'];
  }
  const locale = lang === 'ko' ? 'ko-KR' : 'en-US';
  return [
    new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(
      date
    ),
    new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date),
  ];
}

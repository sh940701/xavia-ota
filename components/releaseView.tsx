import { Box, Grid, HStack, Text } from '@chakra-ui/react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { FaAndroid, FaApple } from 'react-icons/fa';

import { Downloads, PlatformName, ReleaseInfo, ReleaseRow } from '../apiUtils/helpers/releaseInfo';
import { usePage } from './i18n';

export function useReleases() {
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const latest = useRef(0);

  const reload = useCallback(async () => {
    // Only the answer to the latest request is shown, and never the list from before it.
    const request = ++latest.current;
    setLoading(true);
    try {
      const response = await fetch('/api/releases');
      if (request !== latest.current) return;
      if (response.status === 401) {
        // The session ran out while the page was open. Stay in the loading state until the
        // login page replaces this one.
        window.location.href = '/';
        return;
      }
      if (!response.ok) {
        throw new Error(`GET /api/releases: ${response.status}`);
      }
      const body = await response.json();
      if (request !== latest.current) return;
      setReleases(body.releases);
      setFailed(false);
    } catch (error) {
      if (request !== latest.current) return;
      console.error(error);
      setFailed(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { releases, loading, failed, reload };
}

const platformIcon = {
  ios: <FaApple size="0.8rem" color="#374151" aria-hidden />,
  android: <FaAndroid size="0.8rem" color="#16A34A" aria-hidden />,
};
export const platformName = { ios: 'iOS', android: 'Android' };

export function PlatformLabel({ platform }: { platform: PlatformName }) {
  return (
    <HStack spacing={1}>
      {platformIcon[platform]}
      <Text as="span">{platformName[platform]}</Text>
    </HStack>
  );
}

/**
 * Which platform's bundle is new in this release and which was kept from an earlier one, with
 * how often the release was sent to each platform.
 */
export function PlatformCell({
  info,
  known,
  sent,
}: {
  info: ReleaseInfo;
  known: boolean;
  sent: Downloads;
}) {
  const { t } = usePage();
  return (
    <Grid
      templateColumns="auto auto auto"
      columnGap={3}
      rowGap={1}
      alignItems="center"
      justifyContent="start"
      fontSize="sm"
      whiteSpace="nowrap">
      {(['ios', 'android'] as const).map((platform) => {
        const carried = info.onePlatform?.carried === platform;
        return (
          <Fragment key={platform}>
            <Box color="gray.700" fontWeight="500">
              <PlatformLabel platform={platform} />
            </Box>
            {/* A zip with no database row: its message, and so what it carries, is unknown. */}
            <Text
              color={!known || carried || info.rollbackOf ? 'gray.500' : 'green.700'}
              fontSize="xs">
              {!known
                ? '-'
                : carried
                ? t('platform.carried', { stamp: info.onePlatform!.carriedFrom })
                : info.rollbackOf
                ? t('platform.copied', { stamp: info.rollbackOf })
                : t('platform.built')}
            </Text>
            <Text color="gray.700" fontSize="xs" fontWeight="600">
              {t('platform.sent', { count: sent[platform].toLocaleString() })}
            </Text>
          </Fragment>
        );
      })}
    </Grid>
  );
}

export function formatFileSize(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${units[i]}`;
}

export const cardShadow = '0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)';

export const thStyle = {
  color: 'gray.500',
  fontSize: 'xs',
  fontWeight: '600',
  textTransform: 'none' as const,
  letterSpacing: 'normal',
  whiteSpace: 'nowrap' as const,
  py: 4,
};

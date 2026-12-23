import { Box, HStack, Text, VStack } from '@chakra-ui/react';
import { useCallback, useEffect, useState } from 'react';
import { FaAndroid, FaApple } from 'react-icons/fa';

import { PlatformName, ReleaseInfo, ReleaseRow } from '../apiUtils/helpers/releaseInfo';
import { usePage } from './i18n';

export function useReleases() {
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const response = await fetch('/api/releases');
      if (response.status === 401) {
        // The session ran out while the page was open. Stay in the loading state until the
        // login page replaces this one.
        window.location.href = '/';
        return;
      }
      if (!response.ok) {
        throw new Error(`GET /api/releases: ${response.status}`);
      }
      setReleases((await response.json()).releases);
      setFailed(false);
    } catch (error) {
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
const platformLabel = { ios: 'iOS', android: 'Android' };

export function PlatformLabel({ platform }: { platform: PlatformName }) {
  return (
    <HStack spacing={1}>
      {platformIcon[platform]}
      <Text as="span">{platformLabel[platform]}</Text>
    </HStack>
  );
}

/** Which platform's bundle is new in this release, and which was kept from an earlier one. */
export function PlatformCell({ info, known }: { info: ReleaseInfo; known: boolean }) {
  const { t } = usePage();
  if (!known) {
    // A zip with no database row: its message, and so what it carries, is unknown.
    return (
      <Text fontSize="sm" color="gray.400">
        -
      </Text>
    );
  }
  return (
    <VStack align="start" spacing={1}>
      {(['ios', 'android'] as const).map((platform) => {
        const carried = info.onePlatform?.carried === platform;
        return (
          <HStack key={platform} spacing={2} fontSize="sm" whiteSpace="nowrap">
            <Box color="gray.700" fontWeight="500" minW="4.75rem">
              <PlatformLabel platform={platform} />
            </Box>
            <Text color={carried || info.rollbackOf ? 'gray.500' : 'green.700'} fontSize="xs">
              {carried
                ? t('platform.carried', { stamp: info.onePlatform!.carriedFrom })
                : info.rollbackOf
                ? t('platform.copied', { stamp: info.rollbackOf })
                : t('platform.built')}
            </Text>
          </HStack>
        );
      })}
    </VStack>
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

import { Box, HStack, Text, VStack } from '@chakra-ui/react';
import { useCallback, useEffect, useState } from 'react';
import { FaAndroid, FaApple } from 'react-icons/fa';

import { PlatformName, ReleaseInfo, stampOfPath } from '../apiUtils/helpers/releaseInfo';
import { usePage } from './i18n';

export interface Downloads {
  ios: number;
  android: number;
  total: number;
}

/** One row of GET /api/releases. */
export interface ReleaseRow {
  id: string | null;
  path: string;
  runtimeVersion: string;
  timestamp: string;
  size: number;
  commitHash: string | null;
  commitMessage?: string | null;
  updateId: string | null;
  downloads: Downloads;
}

export interface RuntimeGroup {
  runtimeVersion: string;
  /** Newest first, so the first one is what the manifest serves. */
  releases: ReleaseRow[];
  totalDownloads: Downloads;
}

export function useReleases() {
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const response = await fetch('/api/releases');
      if (response.status === 401) {
        // The session ran out while the page was open.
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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { releases, loading, failed, reload };
}

// Stamped releases by stamp, as the manifest orders them. Any other file goes last.
const byNewest = (a: ReleaseRow, b: ReleaseRow) =>
  (stampOfPath(b.path) ?? '').localeCompare(stampOfPath(a.path) ?? '') ||
  new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();

/** Runtimes in the order of their latest publish, each with its releases newest first. */
export function groupByRuntime(releases: ReleaseRow[]): RuntimeGroup[] {
  const groups = new Map<string, ReleaseRow[]>();
  for (const release of [...releases].sort(byNewest)) {
    groups.set(release.runtimeVersion, [...(groups.get(release.runtimeVersion) ?? []), release]);
  }
  return Array.from(groups, ([runtimeVersion, rows]) => ({
    runtimeVersion,
    releases: rows,
    totalDownloads: rows.reduce(
      (sum, row) => ({
        ios: sum.ios + row.downloads.ios,
        android: sum.android + row.downloads.android,
        total: sum.total + row.downloads.total,
      }),
      { ios: 0, android: 0, total: 0 }
    ),
  }));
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
            <Text color={carried ? 'gray.500' : 'green.700'} fontSize="xs">
              {carried
                ? t('platform.carried', { stamp: info.onePlatform!.carriedFrom })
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

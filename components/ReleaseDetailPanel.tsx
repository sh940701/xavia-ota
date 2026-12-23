import { Box, Button, HStack, SimpleGrid, Text } from '@chakra-ui/react';
import { useEffect, useState } from 'react';

import type { PlatformDetail, ReleaseDetail } from '../apiUtils/helpers/ReleaseDetail';
import { ReleaseRow, stampOfPath } from '../apiUtils/helpers/releaseInfo';
import { usePage } from './i18n';
import { PlatformLabel, formatFileSize } from './releaseView';
import { showToast } from './toast';

function CopyLine({ label, value }: { label: string; value: string | null }) {
  const { t } = usePage();
  if (!value) return null;
  return (
    <HStack spacing={3} fontSize="xs" align="baseline">
      <Text color="gray.500" minW="5.5rem">
        {label}
      </Text>
      <Text fontFamily="mono" color="gray.700" wordBreak="break-all">
        {value}
      </Text>
      <Button
        size="xs"
        variant="ghost"
        colorScheme="primary"
        flexShrink={0}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            showToast(t('common.copied'), 'success');
          } catch {
            showToast(t('common.copyFailed'), 'error');
          }
        }}>
        {t('common.copy')}
      </Button>
    </HStack>
  );
}

function PlatformBox({
  platform,
  detail,
  previous,
}: {
  platform: 'ios' | 'android';
  detail: PlatformDetail | null;
  previous: string | null;
}) {
  const { t } = usePage();
  return (
    <Box border="1px" borderColor="gray.200" borderRadius="10px" p={3} bg="white">
      <Box fontSize="sm" fontWeight="600" color="gray.800" mb={2}>
        <PlatformLabel platform={platform} />
      </Box>
      {!detail ? (
        <Text fontSize="sm" color="gray.500">
          {t('detail.missing')}
        </Text>
      ) : (
        <>
          <Text
            fontSize="sm"
            color={detail.sameAsPrevious === false ? 'green.700' : 'gray.600'}
            mb={2}>
            {previous === null
              ? t('detail.first')
              : t(
                  detail.sameAsPrevious === null
                    ? 'detail.unknown'
                    : detail.sameAsPrevious
                    ? 'detail.same'
                    : 'detail.changed',
                  { stamp: previous }
                )}
          </Text>
          <Text fontSize="xs" color="gray.600">
            {t('detail.bundle')} {formatFileSize(detail.bundleSize)}
          </Text>
          <Text fontSize="xs" fontFamily="mono" color="gray.500" wordBreak="break-all">
            {detail.bundle}
          </Text>
          <Text fontSize="xs" color="gray.600" mt={2}>
            {t('detail.assets', { count: detail.assetCount })} {formatFileSize(detail.assetsSize)}
          </Text>
        </>
      )}
    </Box>
  );
}

/** What is inside one release zip. Read from the server when the row is opened. */
export default function ReleaseDetailPanel({ release }: { release: ReleaseRow }) {
  const { t } = usePage();
  const [detail, setDetail] = useState<ReleaseDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const stamp = stampOfPath(release.path);

  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({
      runtimeVersion: release.runtimeVersion,
      release: stamp ?? '',
    });
    fetch(`/api/release-detail?${query}`)
      .then(async (response) => {
        if (response.status === 401) {
          window.location.href = '/';
          return;
        }
        if (!response.ok) throw new Error(`GET /api/release-detail: ${response.status}`);
        const body = await response.json();
        if (current) setDetail(body);
      })
      .catch((error) => {
        console.error(error);
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [release.runtimeVersion, stamp]);

  return (
    <Box px={6} py={4} bg="gray.50">
      {failed && (
        <Text fontSize="sm" color="red.600" role="alert" mb={3}>
          {t('detail.failed')}
        </Text>
      )}
      {!failed && !detail && (
        <Text fontSize="sm" color="gray.500" mb={3}>
          {t('detail.loading')}
        </Text>
      )}
      {detail && (
        <>
          <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={3} mb={3} maxW="60rem">
            <PlatformBox platform="ios" detail={detail.ios} previous={detail.previous} />
            <PlatformBox platform="android" detail={detail.android} previous={detail.previous} />
          </SimpleGrid>
          {detail.appVersion && (
            <HStack spacing={3} fontSize="xs" mb={1}>
              <Text color="gray.500" minW="5.5rem">
                {t('detail.appVersion')}
              </Text>
              <Text color="gray.700">{detail.appVersion}</Text>
            </HStack>
          )}
        </>
      )}
      <HStack spacing={3} fontSize="xs" mb={1}>
        <Text color="gray.500" minW="5.5rem">
          {t('detail.size')}
        </Text>
        <Text color="gray.700">{formatFileSize(release.size)}</Text>
      </HStack>
      <CopyLine label={t('detail.updateId')} value={release.updateId} />
      <CopyLine label={t('detail.commit')} value={release.commitHash} />
      <CopyLine label={t('detail.file')} value={release.path} />
    </Box>
  );
}

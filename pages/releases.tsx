import type { GetServerSideProps } from 'next';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Text,
  Button,
  Badge,
  HStack,
  IconButton,
  AlertDialogHeader,
  AlertDialogContent,
  AlertDialogOverlay,
  AlertDialog,
  AlertDialogBody,
  AlertDialogFooter,
  Flex,
} from '@chakra-ui/react';
import { Fragment, useMemo, useRef, useState } from 'react';
import { SlRefresh } from 'react-icons/sl';

import { activeReleasePaths } from '../apiUtils/helpers/activeReleases';
import { requireAdminPageAuth } from '../apiUtils/helpers/AuthHelper';
import { pageInfoProps } from '../apiUtils/helpers/PageProps';
import {
  ReleaseRow,
  groupByRuntime,
  parseReleaseMessage,
  stampOfPath,
} from '../apiUtils/helpers/releaseInfo';
import Layout from '../components/Layout';
import ReleaseDetailPanel from '../components/ReleaseDetailPanel';
import { formatDateTime, usePage } from '../components/i18n';
import {
  PlatformCell,
  PlatformLabel,
  cardShadow,
  formatFileSize,
  thStyle,
  useReleases,
} from '../components/releaseView';
import { showToast } from '../components/toast';

export default function ReleasesPage() {
  const { t, lang } = usePage();
  const { releases, loading, failed, reload } = useReleases();
  const [selectedRelease, setSelectedRelease] = useState<ReleaseRow | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const groups = useMemo(() => groupByRuntime(releases), [releases]);
  const activePaths = useMemo(() => activeReleasePaths(releases), [releases]);
  const selectedInfo = parseReleaseMessage(selectedRelease?.commitMessage);

  const rollback = async () => {
    if (!selectedRelease) return;
    setRollingBack(true);
    try {
      const response = await fetch('/api/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: selectedRelease.path,
          runtimeVersion: selectedRelease.runtimeVersion,
          commitHash: selectedRelease.commitHash,
          commitMessage: selectedRelease.commitMessage,
        }),
      });
      if (response.status === 401) {
        window.location.href = '/';
        return;
      }
      if (!response.ok) {
        throw new Error(`POST /api/rollback: ${response.status}`);
      }
      showToast(t('rollback.done'), 'success');
      setSelectedRelease(null);
    } catch (error) {
      console.error(error);
      showToast(t('rollback.failed'), 'error');
    } finally {
      // Also after a failure: the server copies the zip before it writes the row, so a failed
      // request may already be live.
      reload();
      setRollingBack(false);
    }
  };

  return (
    <Layout>
      <Flex justifyContent="space-between" alignItems="center" mb={8}>
        <Box>
          <Text as="h1" fontSize="2xl" fontWeight="700" color="gray.800">
            {t('releases.title')}
          </Text>
          <Text color="gray.500" fontSize="sm" mt={1}>
            {t('releases.subtitle')}
          </Text>
        </Box>
        <IconButton
          aria-label={t('common.refresh')}
          title={t('common.refresh')}
          onClick={reload}
          icon={<SlRefresh />}
          borderRadius="10px"
          colorScheme="primary"
          variant="outline"
        />
      </Flex>

      {loading && (
        <Text color="gray.500" fontSize="sm">
          {t('common.loading')}
        </Text>
      )}
      {failed && (
        <Box bg="red.50" border="1px" borderColor="red.200" borderRadius="12px" p={4} role="alert">
          <Text color="red.600" fontSize="sm">
            {t('common.loadFailed')}
          </Text>
        </Box>
      )}

      {!loading && !failed && groups.length === 0 && (
        <Box bg="gray.50" borderRadius="16px" p={8} textAlign="center">
          <Text color="gray.500" fontSize="sm">
            {t('releases.empty')}
          </Text>
        </Box>
      )}

      {!loading &&
        !failed &&
        groups.map((group) => (
          <Box
            key={group.runtimeVersion}
            as="section"
            mb={6}
            bg="white"
            borderRadius="16px"
            boxShadow={cardShadow}
            overflow="hidden">
            <Flex
              px={6}
              py={4}
              alignItems="center"
              justifyContent="space-between"
              borderBottom="1px"
              borderColor="gray.100"
              wrap="wrap"
              gap={3}>
              <HStack spacing={3}>
                <Text as="h2" fontSize="md" fontWeight="700" color="gray.800">
                  {t('release.appVersion', { version: group.runtimeVersion })}
                </Text>
                <Text fontSize="sm" color="gray.500">
                  {t('releases.count', { count: group.releases.length })}
                </Text>
              </HStack>
              <HStack spacing={5} fontSize="sm" color="gray.600">
                {(['ios', 'android'] as const).map((platform) => (
                  <HStack key={platform} spacing={2}>
                    <PlatformLabel platform={platform} />
                    <Text fontWeight="600" color="gray.800">
                      {group.totalDownloads[platform].toLocaleString()}
                    </Text>
                  </HStack>
                ))}
              </HStack>
            </Flex>

            <Box overflowX="auto">
              <Table variant="simple">
                <Thead>
                  <Tr bg="gray.50">
                    <Th {...thStyle} title={t('release.stampHint')}>
                      {t('col.release')}
                    </Th>
                    <Th {...thStyle}>{t('col.status')}</Th>
                    <Th {...thStyle}>{t('col.message')}</Th>
                    <Th {...thStyle}>{t('col.platforms')}</Th>
                    <Th {...thStyle}>{t('col.commit')}</Th>
                    <Th {...thStyle}>{t('col.published')}</Th>
                    <Th {...thStyle} isNumeric>
                      {t('col.iosSent')}
                    </Th>
                    <Th {...thStyle} isNumeric>
                      {t('col.androidSent')}
                    </Th>
                    <Th {...thStyle} isNumeric>
                      {t('col.size')}
                    </Th>
                    <Th {...thStyle}>{t('col.action')}</Th>
                    <Th {...thStyle}>
                      <Box as="span" srOnly>
                        {t('detail.show')}
                      </Box>
                    </Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {group.releases.map((release) => {
                    const info = parseReleaseMessage(release.commitMessage);
                    const isLive = activePaths.has(release.path);
                    const isOpen = openPath === release.path;
                    return (
                      <Fragment key={release.path}>
                        <Tr
                          bg={isLive ? 'green.50' : undefined}
                          borderBottom="1px"
                          borderColor="gray.100">
                          <Td py={4}>
                            <Text
                              title={release.path}
                              fontSize="sm"
                              color="gray.700"
                              fontWeight="500"
                              fontFamily="mono">
                              {stampOfPath(release.path) ?? release.path}
                            </Text>
                            {/* The app reports "<runtime> <these 8 characters>" to the server. */}
                            {release.updateId && (
                              <Text
                                title={`${t('release.updateId')} ${release.updateId}`}
                                fontSize="xs"
                                color="gray.500"
                                fontFamily="mono"
                                whiteSpace="nowrap"
                                mt={1}>
                                ID {release.updateId.slice(0, 8)}
                              </Text>
                            )}
                          </Td>
                          <Td py={4}>
                            <Badge
                              colorScheme={isLive ? 'green' : 'gray'}
                              variant={isLive ? 'solid' : 'subtle'}
                              borderRadius="20px"
                              px={3}
                              py={1}
                              fontSize="xs"
                              fontWeight="600"
                              textTransform="none"
                              whiteSpace="nowrap">
                              {t(isLive ? 'status.live' : 'status.previous')}
                            </Badge>
                          </Td>
                          <Td py={4} minW="14rem" maxW="24rem">
                            <Text fontSize="sm" color={info.message ? 'gray.700' : 'gray.400'}>
                              {info.message || t('common.noMessage')}
                            </Text>
                            {info.rollbackOf && (
                              <Text fontSize="xs" color="purple.600" mt={1}>
                                {t('status.rollbackOf', { stamp: info.rollbackOf })}
                              </Text>
                            )}
                          </Td>
                          <Td py={4}>
                            <PlatformCell info={info} known={release.id !== null} />
                          </Td>
                          <Td py={4}>
                            <Text
                              title={release.commitHash ?? undefined}
                              fontSize="xs"
                              color="gray.500"
                              fontFamily="mono">
                              {release.commitHash?.slice(0, 9) ?? '-'}
                            </Text>
                          </Td>
                          <Td py={4}>
                            <Text fontSize="sm" color="gray.600" whiteSpace="nowrap">
                              {formatDateTime(release.timestamp, lang)}
                            </Text>
                          </Td>
                          <Td py={4} isNumeric>
                            <Text fontSize="sm" color="gray.700" fontWeight="500">
                              {release.downloads.ios.toLocaleString()}
                            </Text>
                          </Td>
                          <Td py={4} isNumeric>
                            <Text fontSize="sm" color="gray.700" fontWeight="500">
                              {release.downloads.android.toLocaleString()}
                            </Text>
                          </Td>
                          <Td py={4} isNumeric>
                            <Text fontSize="sm" color="gray.600" whiteSpace="nowrap">
                              {formatFileSize(release.size)}
                            </Text>
                          </Td>
                          <Td py={4}>
                            {/* The rollback route needs the commit hash of a database row. */}
                            {!isLive && release.commitHash && (
                              <Button
                                size="sm"
                                variant="outline"
                                colorScheme="orange"
                                borderRadius="8px"
                                fontSize="xs"
                                fontWeight="600"
                                aria-label={t('rollback.for', {
                                  stamp: stampOfPath(release.path) ?? release.path,
                                })}
                                onClick={() => setSelectedRelease(release)}>
                                {t('rollback.button')}
                              </Button>
                            )}
                          </Td>
                          <Td py={4}>
                            {stampOfPath(release.path) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                colorScheme="primary"
                                borderRadius="8px"
                                fontSize="xs"
                                aria-expanded={isOpen}
                                aria-label={t('detail.for', {
                                  stamp: stampOfPath(release.path) ?? '',
                                })}
                                onClick={() => setOpenPath(isOpen ? null : release.path)}>
                                {t(isOpen ? 'detail.hide' : 'detail.show')}
                              </Button>
                            )}
                          </Td>
                        </Tr>
                        {isOpen && (
                          <Tr>
                            <Td colSpan={11} p={0}>
                              <ReleaseDetailPanel release={release} />
                            </Td>
                          </Tr>
                        )}
                      </Fragment>
                    );
                  })}
                </Tbody>
              </Table>
            </Box>
          </Box>
        ))}

      <AlertDialog
        isOpen={selectedRelease !== null}
        leastDestructiveRef={cancelRef}
        onClose={() => setSelectedRelease(null)}
        isCentered>
        <AlertDialogOverlay backdropFilter="blur(4px)">
          <AlertDialogContent borderRadius="16px" boxShadow="0 25px 50px rgba(0,0,0,0.2)">
            <AlertDialogHeader fontSize="lg" fontWeight="700" color="gray.800" pb={2}>
              {t('rollback.title')}
            </AlertDialogHeader>

            <AlertDialogBody>
              <Text color="gray.600" fontSize="sm" mb={4}>
                {t('rollback.body', { version: selectedRelease?.runtimeVersion ?? '' })}
              </Text>
              <Box bg="gray.50" borderRadius="10px" p={3} mb={3}>
                <Text fontSize="sm" fontFamily="mono" color="gray.700">
                  {selectedRelease && (stampOfPath(selectedRelease.path) ?? selectedRelease.path)}
                </Text>
                <Text fontSize="sm" color="gray.700" mt={1}>
                  {selectedInfo.message || t('common.noMessage')}
                </Text>
                <Text fontSize="xs" fontFamily="mono" color="gray.500" mt={1}>
                  {selectedRelease?.commitHash}
                </Text>
              </Box>
              <Box bg="orange.50" border="1px" borderColor="orange.200" borderRadius="10px" p={3}>
                <Text fontSize="sm" color="orange.700">
                  {t('rollback.note')}
                </Text>
              </Box>
            </AlertDialogBody>

            <AlertDialogFooter gap={2}>
              <Button
                ref={cancelRef}
                onClick={() => setSelectedRelease(null)}
                variant="ghost"
                borderRadius="8px">
                {t('common.cancel')}
              </Button>
              <Button
                colorScheme="red"
                borderRadius="8px"
                isLoading={rollingBack}
                onClick={rollback}>
                {t('rollback.confirm')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Layout>
  );
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  return requireAdminPageAuth(context) ?? { props: pageInfoProps(context) };
};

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
  Radio,
  RadioGroup,
  Stack,
} from '@chakra-ui/react';
import { Fragment, useMemo, useRef, useState } from 'react';
import { SlRefresh } from 'react-icons/sl';

import { activeReleasePaths } from '../apiUtils/helpers/activeReleases';
import { requireAdminPageAuth } from '../apiUtils/helpers/AuthHelper';
import { pageInfoProps } from '../apiUtils/helpers/PageProps';
import {
  PlatformName,
  ReleaseRow,
  groupByRuntime,
  parseReleaseMessage,
  stampOfPath,
} from '../apiUtils/helpers/releaseInfo';
import Layout from '../components/Layout';
import ReleaseDetailPanel from '../components/ReleaseDetailPanel';
import { formatDateAndTime, usePage } from '../components/i18n';
import {
  PlatformCell,
  PlatformLabel,
  cardShadow,
  platformName,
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
  // Both platforms unless the dialog says otherwise.
  const [target, setTarget] = useState<'both' | PlatformName>('both');
  const other = target === 'ios' ? 'android' : 'ios';

  const groups = useMemo(() => groupByRuntime(releases), [releases]);
  const activePaths = useMemo(() => activeReleasePaths(releases), [releases]);
  const selectedInfo = parseReleaseMessage(selectedRelease?.commitMessage);

  const rollback = async () => {
    if (!selectedRelease) return;
    setRollingBack(true);
    try {
      const response = await fetch(target === 'both' ? '/api/rollback' : '/api/rollback-platform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          target === 'both'
            ? {
                path: selectedRelease.path,
                runtimeVersion: selectedRelease.runtimeVersion,
                commitHash: selectedRelease.commitHash,
                commitMessage: selectedRelease.commitMessage,
              }
            : {
                runtimeVersion: selectedRelease.runtimeVersion,
                release: stampOfPath(selectedRelease.path),
                platform: target,
              }
        ),
      });
      if (response.status === 401) {
        window.location.href = '/';
        return;
      }
      if (response.status === 409 && target !== 'both') {
        // Refused: nothing was published.
        showToast(t('rollback.refused'), 'error');
      } else if (!response.ok) {
        throw new Error(`POST ${response.url}: ${response.status}`);
      } else {
        showToast(t('rollback.done'), 'success');
      }
    } catch (error) {
      console.error(error);
      showToast(t('rollback.failed'), 'error');
    }
    // Also after a failure: the server copies the zip before it writes the row, so a failed
    // request may already be live. The dialog closes so that the list is read before a retry.
    setSelectedRelease(null);
    setRollingBack(false);
    reload();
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
              <Table variant="simple" size="sm">
                <Thead>
                  <Tr bg="gray.50">
                    <Th {...thStyle} title={t('release.stampHint')}>
                      {t('col.release')}
                    </Th>
                    <Th {...thStyle}>{t('col.status')}</Th>
                    <Th {...thStyle}>{t('col.message')}</Th>
                    <Th {...thStyle}>{t('col.platforms')}</Th>
                    <Th {...thStyle}>{t('col.published')}</Th>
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
                            {release.commitHash && (
                              <Text
                                title={release.commitHash}
                                fontSize="xs"
                                color="gray.500"
                                fontFamily="mono"
                                whiteSpace="nowrap">
                                {t('detail.commit')} {release.commitHash.slice(0, 9)}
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
                          <Td py={4} minW="10rem" maxW="24rem">
                            <Text fontSize="sm" color={info.message ? 'gray.700' : 'gray.400'}>
                              {info.message || t('common.noMessage')}
                            </Text>
                            {info.rollbackOf && (
                              <Text fontSize="xs" color="purple.600" mt={1}>
                                {info.platformRollback && info.onePlatform
                                  ? t('status.platformRollbackOf', {
                                      platform: platformName[info.onePlatform.built],
                                      stamp: info.rollbackOf,
                                    })
                                  : t('status.rollbackOf', { stamp: info.rollbackOf })}
                              </Text>
                            )}
                          </Td>
                          <Td py={4}>
                            <PlatformCell
                              info={info}
                              known={release.id !== null}
                              sent={release.downloads}
                            />
                          </Td>
                          <Td py={4}>
                            {formatDateAndTime(release.timestamp, lang).map((part, index) => (
                              <Text
                                key={part}
                                fontSize={index ? 'xs' : 'sm'}
                                color={index ? 'gray.500' : 'gray.600'}
                                whiteSpace="nowrap">
                                {part}
                              </Text>
                            ))}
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
                                onClick={() => {
                                  setTarget('both');
                                  setSelectedRelease(release);
                                }}>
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
                                aria-label={`${t(isOpen ? 'detail.hide' : 'detail.show')}: ${
                                  stampOfPath(release.path) ?? ''
                                }`}
                                onClick={() => setOpenPath(isOpen ? null : release.path)}>
                                {t(isOpen ? 'detail.hide' : 'detail.show')}
                              </Button>
                            )}
                          </Td>
                        </Tr>
                        {isOpen && (
                          <Tr>
                            <Td colSpan={7} p={0}>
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
        onClose={() => {
          // Closing must not look like a cancel while the request is on its way.
          if (!rollingBack) setSelectedRelease(null);
        }}
        isCentered>
        <AlertDialogOverlay backdropFilter="blur(4px)">
          <AlertDialogContent borderRadius="16px" boxShadow="0 25px 50px rgba(0,0,0,0.2)">
            <AlertDialogHeader fontSize="lg" fontWeight="700" color="gray.800" pb={2}>
              {t('rollback.title')}
            </AlertDialogHeader>

            <AlertDialogBody>
              <Text color="gray.600" fontSize="sm" mb={4}>
                {target === 'both'
                  ? t('rollback.body', { version: selectedRelease?.runtimeVersion ?? '' })
                  : t('rollback.bodyOnly', {
                      version: selectedRelease?.runtimeVersion ?? '',
                      platform: platformName[target],
                      other: platformName[other],
                    })}
              </Text>
              <RadioGroup
                aria-label={t('rollback.target')}
                value={target}
                onChange={(value) => setTarget(value as typeof target)}
                isDisabled={rollingBack}
                colorScheme="primary"
                mb={4}>
                <Text fontSize="xs" fontWeight="600" color="gray.500" mb={2}>
                  {t('rollback.target')}
                </Text>
                <Stack direction="row" spacing={5}>
                  <Radio value="both">
                    <Text fontSize="sm">{t('rollback.both')}</Text>
                  </Radio>
                  {(['ios', 'android'] as const).map((platform) => (
                    <Radio key={platform} value={platform}>
                      <Text fontSize="sm">
                        {t('rollback.only', { platform: platformName[platform] })}
                      </Text>
                    </Radio>
                  ))}
                </Stack>
              </RadioGroup>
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
                  {target === 'both'
                    ? t('rollback.note')
                    : t('rollback.noteOnly', {
                        platform: platformName[target],
                        other: platformName[other],
                      })}
                </Text>
              </Box>
            </AlertDialogBody>

            <AlertDialogFooter gap={2}>
              <Button
                ref={cancelRef}
                isDisabled={rollingBack}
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

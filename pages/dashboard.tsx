import type { GetServerSideProps } from 'next';
import NextLink from 'next/link';
import {
  Badge,
  Box,
  Flex,
  IconButton,
  Link,
  SimpleGrid,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
} from '@chakra-ui/react';
import { useMemo } from 'react';
import { FaCloudDownloadAlt, FaBoxOpen, FaApple, FaAndroid } from 'react-icons/fa';
import { SlRefresh } from 'react-icons/sl';

import { requireAdminPageAuth } from '../apiUtils/helpers/AuthHelper';
import { ServerInfo, pageInfoProps, serverInfo } from '../apiUtils/helpers/PageProps';
import {
  groupByRuntime,
  isDevHost,
  parseReleaseMessage,
  stampOfPath,
} from '../apiUtils/helpers/releaseInfo';
import Layout from '../components/Layout';
import { formatDateTime, usePage } from '../components/i18n';
import { PlatformCell, cardShadow, thStyle, useReleases } from '../components/releaseView';

interface StatCardProps {
  label: string;
  /** Null until the list has loaded. */
  value: number | null;
  icon: React.ReactNode;
  iconColor: string;
  iconBg: string;
}

function StatCard({ label, value, icon, iconColor, iconBg }: StatCardProps) {
  return (
    <Box bg="white" borderRadius="16px" p={6} boxShadow={cardShadow}>
      <Flex justifyContent="space-between" alignItems="flex-start">
        <Box>
          <Text color="gray.500" fontSize="sm" fontWeight="500" mb={3}>
            {label}
          </Text>
          <Text fontSize="3xl" fontWeight="700" color="gray.800" lineHeight={1}>
            {value === null ? '-' : value.toLocaleString()}
          </Text>
        </Box>
        <Box
          w="48px"
          h="48px"
          borderRadius="12px"
          bg={iconBg}
          display="flex"
          alignItems="center"
          justifyContent="center"
          color={iconColor}
          fontSize="20px"
          flexShrink={0}
          aria-hidden>
          {icon}
        </Box>
      </Flex>
    </Box>
  );
}

export default function Dashboard({ server }: { server: ServerInfo }) {
  const { t, lang, host } = usePage();
  const { releases, loading, failed, reload } = useReleases();
  const groups = useMemo(() => groupByRuntime(releases), [releases]);
  const ready = !loading && !failed;
  // Only a stamped zip is served, so a runtime holding other files alone has nothing live.
  const live = groups.filter((group) => stampOfPath(group.releases[0].path));
  const sent = groups.reduce(
    (sum, group) => ({
      ios: sum.ios + group.totalDownloads.ios,
      android: sum.android + group.totalDownloads.android,
      total: sum.total + group.totalDownloads.total,
    }),
    { ios: 0, android: 0, total: 0 }
  );

  return (
    <Layout>
      <Flex justifyContent="space-between" alignItems="center" mb={8}>
        <Box>
          <Text as="h1" fontSize="2xl" fontWeight="700" color="gray.800">
            {t('dashboard.title')}
          </Text>
          <Text color="gray.500" fontSize="sm" mt={1}>
            {t('dashboard.subtitle')}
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

      <Box bg="white" borderRadius="16px" boxShadow={cardShadow} mb={6} overflow="hidden">
        <Flex px={6} py={4} alignItems="center" justifyContent="space-between">
          <Text as="h2" fontSize="md" fontWeight="700" color="gray.800">
            {t('dashboard.live')}
          </Text>
          <Link as={NextLink} href="/releases" fontSize="sm" color="primary.500" fontWeight="600">
            {t('dashboard.allReleases')}
          </Link>
        </Flex>

        {loading && (
          <Text color="gray.500" fontSize="sm" px={6} pb={6}>
            {t('common.loading')}
          </Text>
        )}
        {failed && (
          <Text color="red.600" fontSize="sm" px={6} pb={6} role="alert">
            {t('common.loadFailed')}
          </Text>
        )}
        {!loading && !failed && live.length === 0 && (
          <Text color="gray.500" fontSize="sm" px={6} pb={6}>
            {t('dashboard.liveEmpty')}
          </Text>
        )}
        {!loading && !failed && live.length > 0 && (
          <Box overflowX="auto">
            <Table variant="simple">
              <Thead>
                <Tr bg="gray.50">
                  <Th {...thStyle}>{t('col.appVersion')}</Th>
                  <Th {...thStyle}>{t('col.release')}</Th>
                  <Th {...thStyle}>{t('col.message')}</Th>
                  <Th {...thStyle}>{t('col.platforms')}</Th>
                  <Th {...thStyle}>{t('col.published')}</Th>
                  <Th {...thStyle} isNumeric>
                    {t('col.iosSent')}
                  </Th>
                  <Th {...thStyle} isNumeric>
                    {t('col.androidSent')}
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {live.map(({ runtimeVersion, releases: [release] }) => {
                  const info = parseReleaseMessage(release.commitMessage);
                  return (
                    <Tr key={runtimeVersion} borderBottom="1px" borderColor="gray.100">
                      <Td py={4}>
                        <Badge
                          colorScheme="purple"
                          variant="subtle"
                          borderRadius="6px"
                          px={2}
                          py="2px"
                          fontSize="sm"
                          textTransform="none">
                          {runtimeVersion}
                        </Badge>
                      </Td>
                      <Td py={4}>
                        <Text fontSize="sm" fontFamily="mono" color="gray.700">
                          {stampOfPath(release.path)}
                        </Text>
                      </Td>
                      <Td py={4} maxW="22rem">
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
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          </Box>
        )}
      </Box>

      <Box bg="white" borderRadius="16px" boxShadow={cardShadow} p={6} mb={6}>
        <Text as="h2" fontSize="md" fontWeight="700" color="gray.800" mb={3}>
          {t('dashboard.howTitle')}
        </Text>
        <Box as="ul" pl={5} color="gray.600" fontSize="sm" lineHeight="1.8" maxW="46rem">
          {host && <li>{t(isDevHost(host) ? 'dashboard.howDev' : 'dashboard.howProd')}</li>}
          <li>{t('dashboard.howVersion')}</li>
          <li>{t('dashboard.howNone')}</li>
          <li>{t('dashboard.howPlatform')}</li>
          <li>{t('dashboard.howRollback')}</li>
          <li>{t('dashboard.howSent')}</li>
        </Box>
      </Box>

      <SimpleGrid columns={{ base: 1, md: 2, xl: 4 }} spacing={5} mb={6}>
        <StatCard
          label={t('dashboard.totalReleases')}
          value={ready ? releases.length : null}
          icon={<FaBoxOpen />}
          iconColor="#5655D7"
          iconBg="#EEEEF9"
        />
        <StatCard
          label={t('dashboard.totalSent')}
          value={ready ? sent.total : null}
          icon={<FaCloudDownloadAlt />}
          iconColor="#0EA5E9"
          iconBg="#E0F2FE"
        />
        <StatCard
          label={t('dashboard.iosSent')}
          value={ready ? sent.ios : null}
          icon={<FaApple />}
          iconColor="#374151"
          iconBg="#F3F4F6"
        />
        <StatCard
          label={t('dashboard.androidSent')}
          value={ready ? sent.android : null}
          icon={<FaAndroid />}
          iconColor="#16A34A"
          iconBg="#DCFCE7"
        />
      </SimpleGrid>

      <Box bg="white" borderRadius="16px" boxShadow={cardShadow} p={6}>
        <Text as="h2" fontSize="md" fontWeight="700" color="gray.800" mb={3}>
          {t('server.title')}
        </Text>
        <Box
          as="dl"
          display="grid"
          gridTemplateColumns="8rem 1fr"
          rowGap={2}
          fontSize="sm"
          color="gray.700"
          mb={3}>
          <Text as="dt" color="gray.500">
            {t('server.host')}
          </Text>
          <Text as="dd">{host ?? '-'}</Text>
          <Text as="dt" color="gray.500">
            {t('server.storage')}
          </Text>
          <Text as="dd">{server.storage ?? '-'}</Text>
          <Text as="dt" color="gray.500">
            {t('server.database')}
          </Text>
          <Text as="dd">{server.database ?? '-'}</Text>
          <Text as="dt" color="gray.500">
            {t('server.signing')}
          </Text>
          <Text as="dd">
            {server.signingKeyFingerprint ? (
              <>
                {t('server.signingOn')}
                <Text as="span" color="gray.500" ml={2} fontFamily="mono" fontSize="xs">
                  {t('server.fingerprint', { fingerprint: server.signingKeyFingerprint })}
                </Text>
              </>
            ) : (
              t('server.signingOff')
            )}
          </Text>
        </Box>
        <Text color="gray.500" fontSize="xs" maxW="46rem">
          {t('server.note')}
        </Text>
      </Box>
    </Layout>
  );
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  return (
    requireAdminPageAuth(context) ?? { props: { ...pageInfoProps(context), server: serverInfo() } }
  );
};

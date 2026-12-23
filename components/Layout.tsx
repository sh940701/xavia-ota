import { Badge, Box, Flex, VStack, Text, FlexProps } from '@chakra-ui/react';
import { useRouter } from 'next/router';
import { FaGlobe, FaSignOutAlt, FaTachometerAlt, FaTags } from 'react-icons/fa';
import Image from 'next/image';

import { isDevHost } from '../apiUtils/helpers/releaseInfo';
import { LANG_COOKIE, usePage } from './i18n';

const sideItem = {
  as: 'button' as const,
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  px: 4,
  py: '10px',
  w: 'full',
  borderRadius: '10px',
  color: 'white',
  fontSize: 'sm',
  textAlign: 'left' as const,
  transition: 'all 0.15s ease',
  _focusVisible: { outline: '2px solid white', outlineOffset: '2px' },
};

export default function Layout({ children, ...props }: { children: React.ReactNode } & FlexProps) {
  const router = useRouter();
  const { t, lang, host } = usePage();

  const navItems = [
    { name: t('nav.dashboard'), path: '/dashboard', icon: <FaTachometerAlt size="1rem" /> },
    { name: t('nav.releases'), path: '/releases', icon: <FaTags size="1rem" /> },
  ];

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } finally {
      router.push('/');
    }
  };

  // The server reads the cookie, so the page comes back already in the other language.
  const switchLanguage = () => {
    const next = lang === 'ko' ? 'en' : 'ko';
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.reload();
  };

  return (
    <Flex height="100vh" overflow="hidden">
      {/* Sidebar */}
      <Box
        w="240px"
        flexShrink={0}
        display="flex"
        flexDirection="column"
        py={6}
        px={4}
        style={{
          background: 'linear-gradient(180deg, #5655D7 0%, #3d3cb8 100%)',
        }}>
        {/* Logo */}
        <Box mb={host ? 4 : 10} px={2} pt={2}>
          <Image
            src="/xavia_logo.png"
            width={140}
            height={48}
            style={{ objectFit: 'contain', filter: 'brightness(0) invert(1)' }}
            alt="Xavia"
          />
        </Box>

        {/* Which server this is: dev and prod dashboards look the same otherwise. */}
        {host && (
          <Box mb={8} px={2}>
            <Badge
              colorScheme={isDevHost(host) ? 'orange' : 'green'}
              variant="solid"
              borderRadius="6px"
              px={2}
              py="2px"
              fontSize="xs"
              textTransform="none">
              {t(isDevHost(host) ? 'env.dev' : 'env.prod')}
            </Badge>
            <Text color="white" fontSize="xs" mt={2} opacity={0.85} wordBreak="break-all">
              {host}
            </Text>
          </Box>
        )}

        {/* Nav */}
        <VStack as="nav" spacing={1} align="stretch" flex={1}>
          {navItems.map((item) => {
            const isActive = router.pathname === item.path;
            return (
              <Box
                key={item.path}
                {...sideItem}
                aria-current={isActive ? 'page' : undefined}
                bg={isActive ? 'rgba(255,255,255,0.18)' : 'transparent'}
                fontWeight={isActive ? '600' : '400'}
                opacity={isActive ? 1 : 0.72}
                _hover={{ bg: 'rgba(255,255,255,0.14)', opacity: 1 }}
                onClick={() => router.push(item.path)}>
                {item.icon}
                <Text>{item.name}</Text>
              </Box>
            );
          })}
        </VStack>

        <Box
          {...sideItem}
          opacity={0.65}
          _hover={{ bg: 'rgba(255,255,255,0.12)', opacity: 1 }}
          onClick={switchLanguage}>
          <FaGlobe size="1rem" />
          <Text lang={lang === 'ko' ? 'en' : 'ko'}>{t('nav.language')}</Text>
        </Box>

        {/* Logout */}
        <Box
          {...sideItem}
          opacity={0.65}
          _hover={{ bg: 'rgba(255,255,255,0.12)', opacity: 1 }}
          onClick={handleLogout}>
          <FaSignOutAlt size="1rem" />
          <Text>{t('nav.logout')}</Text>
        </Box>
      </Box>

      {/* Content */}
      <Box as="main" flex={1} overflow="auto" p={8} bg="#F7F8FA" {...props}>
        {children}
      </Box>
    </Flex>
  );
}

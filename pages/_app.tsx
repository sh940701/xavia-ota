import { AppProps } from 'next/app';
import { useEffect } from 'react';

import { PageContext, parseLang } from '../components/i18n';
import Providers from './ChakraProvider';
import '../styles/globals.css';

function MyApp({ Component, pageProps }: AppProps) {
  const lang = parseLang(pageProps.lang);
  const host = typeof pageProps.host === 'string' ? pageProps.host : null;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <Providers>
      <PageContext.Provider value={{ lang, host }}>
        <Component {...pageProps} />
      </PageContext.Provider>
    </Providers>
  );
}

export default MyApp;

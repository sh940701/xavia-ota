import { AppProps } from 'next/app';
import { PageContext, parseLang } from '../components/i18n';
import Providers from './ChakraProvider';
import '../styles/globals.css';

function MyApp({ Component, pageProps }: AppProps) {
  const lang = parseLang(pageProps.lang);
  const host = typeof pageProps.host === 'string' ? pageProps.host : null;

  return (
    <Providers>
      <PageContext.Provider value={{ lang, host }}>
        <Component {...pageProps} />
      </PageContext.Provider>
    </Providers>
  );
}

export default MyApp;

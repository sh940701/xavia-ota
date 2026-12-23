import Document, {
  DocumentContext,
  DocumentInitialProps,
  Head,
  Html,
  Main,
  NextScript,
} from 'next/document';

import { parseCookieHeader } from '../apiUtils/helpers/AuthHelper';
import { LANG_COOKIE, Lang, parseLang } from '../components/i18n';

// Sets <html lang> on the server, from the same cookie the pages read.
export default class AppDocument extends Document<{ lang: Lang }> {
  static async getInitialProps(
    context: DocumentContext
  ): Promise<DocumentInitialProps & { lang: Lang }> {
    const initialProps = await Document.getInitialProps(context);
    const cookies = parseCookieHeader(context.req?.headers.cookie);
    return { ...initialProps, lang: parseLang(cookies[LANG_COOKIE]) };
  }

  render() {
    return (
      <Html lang={this.props.lang}>
        <Head />
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}

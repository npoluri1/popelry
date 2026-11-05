import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { AuthProvider } from '@/components/auth/auth-provider';
import { ShortlistShell } from '@/components/shortlist-shell';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { TabBar } from '@/components/tabbar';
import { routing } from '@/i18n/routing';

// `../globals.css`, not `./globals.css` — this layout lives in the [locale]
// segment, and the stylesheet lives one level up. A wrong relative path here is
// a build error that reads as an unrelated missing-module message.
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'metadata' });

  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      // Every locale variant is discoverable. Missing one is a ranking loss.
      languages: Object.fromEntries(
        routing.locales.map((l) => [l, `/${l}`]),
      ),
    },
    openGraph: {
      title: t('title'),
      description: t('description'),
      type: 'website',
    },
    robots: { index: true, follow: true },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
  }

  // Enables static rendering for a locale. Without it every component is
  // dynamic, which costs a render per request for pages that never change.
  setRequestLocale(locale);

  return (
    // lang on <html> is a screen-reader and translation-engine signal, not
    // decoration. Without it a Hindi page is read by an English voice.
    //
    // suppressHydrationWarning is on <html> and <body> because browser
    // extensions (Grammarly adds data-gr-ext-installed and
    // data-new-gr-c-s-check-loaded; password managers and others add their own)
    // mutate these two elements before React hydrates. React then compares the
    // DOM it finds against the server HTML, sees attributes it did not render,
    // and reports a hydration mismatch it cannot patch — which surfaces as a
    // console error on every page for every user who has an extension installed.
    //
    // This is the documented remedy and it is deliberately scoped to the two
    // elements extensions touch. It suppresses attribute mismatches on those
    // elements only; it does not hide a genuine mismatch anywhere in the app,
    // and it does not change what is rendered.
    <html lang={locale} suppressHydrationWarning>
      <body suppressHydrationWarning>
        {/* No `messages` prop: next-intl inherits them from the server request
            config. Passing them explicitly here would mean loading every
            locale's catalogue twice. */}
        <NextIntlClientProvider locale={locale}>
          {/* One session owner for the whole locale tree. Mounted at the layout
              so the header's account island, the login form and the wallet page
              all read the same state instead of each calling `me` separately. */}
          <AuthProvider>
          {/* One shortlist owner for the whole locale, wrapping everything that
              can read or change it. Mounted here rather than inside a page because
              the header's count and a card's toggle have to see the same list —
              two hooks would each hold their own copy and drift apart on the first
              tap. */}
          <ShortlistShell>
            {/* Header, tab bar and footer live here rather than on each page, so
                every route is framed identically. Each page owns its own <main>
                — nesting a second <main> inside a layout one is invalid HTML and
                breaks the skip-to-content pattern screen readers rely on. */}
            <SiteHeader locale={locale} />
            {children}
            <SiteFooter locale={locale} />
            <TabBar locale={locale} />
          </ShortlistShell>
          </AuthProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

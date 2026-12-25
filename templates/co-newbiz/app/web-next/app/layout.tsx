import type { Metadata } from "next";
import { ThemeBootstrap } from "../components/ThemeBootstrap.tsx";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import type { CSSProperties } from "react";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { defaultLocale, getLocaleEntry, intlTag, isLocale, localeDirection, typographyStyle } from "../i18n/config.ts";
import { AuthProvider } from "../lib/auth-client.tsx";
import { GlossaryProvider } from "../lib/glossary-provider.tsx";
import { ToastProvider } from "../components/ui.tsx";
import { AppShell } from "../components/AppShell.tsx";
import "./styles.css";

// Phase 3 port of app/web/src/App.tsx's provider tree
// (AuthProvider > GlossaryProvider > routed content). react-router-dom's
// <BrowserRouter> has no Next.js equivalent needed — the App Router itself
// is the router.

// WCAG 2.4.2 (axe document-title): every page needs a <title>. Pages inherit this default.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  // `titleSuffix` lives under pages.titles (locale restructure); scope a
  // second translator there, matching every other pages.titles consumer.
  const tTitles = await getTranslations("pages.titles");
  return {
    title: { default: t("appName"), template: `%s · ${tTitles("titleSuffix")}` },
  };
}

// Registry typography hints (design 2026-12-19-multilingual-coverage §11.4) are
// applied inline on <html> from i18n/locales.json: font stack via --font-sans,
// line-break/word-break per script. Korean keeps its existing keep-all prose rules.

export default async function RootLayout({ children }: { children: ReactNode }) {
  const resolved = await getLocale();
  const locale = isLocale(resolved) ? resolved : defaultLocale;
  const entry = getLocaleEntry(locale);
  const style = typographyStyle(locale) as CSSProperties;
  return (
    <html
      lang={entry?.intlTag ?? intlTag(locale)}
      dir={localeDirection(locale)}
      data-locale={locale}
      style={Object.keys(style).length > 0 ? style : undefined}
      suppressHydrationWarning
    >
      <head>
        <ThemeBootstrap />
      </head>
      <body>
        <NextIntlClientProvider messages={await getMessages()}>
          <AuthProvider>
            <ToastProvider>
              <GlossaryProvider>
                <AppShell>{children}</AppShell>
              </GlossaryProvider>
            </ToastProvider>
          </AuthProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

"use client";

// /admin/source-domains — admin management of the S1 source-domain registry
// (design 2026-12-15-s1-search-source-acquisition W3). Admin only through
// app/admin/layout.tsx (AdminGuard).
import { useTranslations } from "next-intl";
import { PageHeader } from "../../../components/layout.tsx";
import { SourceDomainsSection } from "../../../components/admin/SourceDomainsSection.tsx";

export default function AdminSourceDomainsPage() {
  const t = useTranslations("admin.sourceDomains");
  return (
    <main>
      <PageHeader title={t("title")} description={t("intro")} />
      <SourceDomainsSection />
    </main>
  );
}

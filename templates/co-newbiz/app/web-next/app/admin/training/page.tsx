"use client";

// /admin/training — training demo scenario console (dedicated training
// deployment profile only for mutations). Admin only through
// app/admin/layout.tsx (AdminGuard).
import { useTranslations } from "next-intl";
import { PageHeader } from "../../../components/layout.tsx";
import { TrainingSection } from "../../../components/admin/training/TrainingSection.tsx";

export default function AdminTrainingPage() {
  const t = useTranslations("admin.training");
  return (
    <main>
      <PageHeader title={t("title")} description={t("intro")} />
      <TrainingSection />
    </main>
  );
}

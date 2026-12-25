"use client";

import { useTranslations } from "next-intl";
import { useAdminLabel } from "../console/admin-ui.tsx";

/** Shared label resolvers for training personas, account kinds, roles and locales. */
export function useTrainingLabels() {
  const t = useTranslations("admin.training");
  const adminLabel = useAdminLabel();

  function persona(code: string): string {
    switch (code) {
      case "lead":
        return t("personas.lead");
      case "analyst":
        return t("personas.analyst");
      case "viewer":
        return t("personas.viewer");
      case "entity-reviewer":
        return t("personas.entityReviewer");
      case "group-reviewer":
        return t("personas.groupReviewer");
      case "admin":
        return t("personas.admin");
      default:
        return code;
    }
  }

  function accountKind(code: string): string {
    switch (code) {
      case "learner":
        return t("accountKinds.learner");
      case "admin":
        return t("accountKinds.admin");
      case "system_fixture":
        return t("accountKinds.systemFixture");
      default:
        return code;
    }
  }

  function locale(code: string): string {
    switch (code) {
      case "ko":
        return t("locale.ko");
      case "en":
        return t("locale.en");
      case "ja":
        return t("locale.ja");
      default:
        return code;
    }
  }

  function role(code: string | null | undefined): string {
    return adminLabel("role", code);
  }

  function userStatus(code: string | null | undefined): string {
    return adminLabel("userStatus", code);
  }

  const mode = (value: string): string =>
    value === "showcase" ? t("scenario.modeShowcase") : t("scenario.modePractice");
  const track = (value: string): string =>
    value === "greenfield" ? t("scenario.trackGreenfield") : t("scenario.trackBrownfield");

  return { persona, accountKind, role, userStatus, locale, mode, track };
}

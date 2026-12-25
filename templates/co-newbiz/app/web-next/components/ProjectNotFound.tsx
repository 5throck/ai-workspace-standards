"use client";

// 접근 불가 프로젝트 상태 (design 2026-10-11-ui-label-and-mobile-table-sweep §4):
// 프로세스 조회가 403/404이면 단계 외피(stage chrome) 없이 상태 화면을
// 렌더한다. 403과 404를 사용자에게 구분하지 않는다(존재 여부 누출 방지).
import Link from "next/link";
import { useTranslations } from "next-intl";

export function ProjectNotFound() {
  const t = useTranslations("components.projectNotFound");
  return (
    <main className="p-6">
      <section className="status-page" role="alert">
        <h1>{t("heading")}</h1>
        <p className="status-page-text">{t("text")}</p>
        <p>
          <Link className="btn-ghost" href="/projects">
            {t("projectsLink")}
          </Link>{" "}
          <Link className="btn-ghost" href="/deals">
            {t("dealsLink")}
          </Link>
        </p>
      </section>
    </main>
  );
}

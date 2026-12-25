"use client";

// Glossary term registration form — split from GlossarySections.tsx to keep the module under the 500-line cap.
import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import type { AdminConsoleState } from "./useAdminActions.ts";
import { useAdminLabel } from "./admin-ui.tsx";
import {
  addAliases,
  buildGlossaryLocaleMap,
  findGlossaryDuplicates,
  GLOSSARY_FIELD_MAX_LENGTH,
  GLOSSARY_OWNER_KEYS,
  suggestKey,
  type GlossaryIdentityField,
} from "../../../lib/glossary-form.ts";

const GLOSSARY_CATEGORIES = ["business", "financial", "legal", "technical", "industry", "unit"] as const;
const GLOSSARY_FORM_LOCALES = [
  {
    code: "ko",
    localeLabelKey: "localeKo",
    definitionLabelKey: "labelDefinitionKo",
    whyLabelKey: "labelWhyKo",
    required: true,
  },
  {
    code: "en",
    localeLabelKey: "localeEn",
    definitionLabelKey: "labelDefinitionEn",
    whyLabelKey: "labelWhyEn",
    required: true,
  },
  {
    code: "ja",
    localeLabelKey: "localeJa",
    definitionLabelKey: "labelDefinitionJa",
    whyLabelKey: "labelWhyJa",
    required: false,
  },
] as const;

interface TermDraft {
  key: string;
  ko: string;
  en: string;
  category: string;
  owner: string;
  aliases: string[];
  definition: Record<string, string>;
  why_it_matters: Record<string, string>;
}

const EMPTY_DRAFT: TermDraft = {
  key: "",
  ko: "",
  en: "",
  category: "business",
  owner: "glossary-curator",
  aliases: [],
  definition: { ko: "", en: "", ja: "" },
  why_it_matters: { ko: "", en: "", ja: "" },
};
const FIELD_CLASS = "flex flex-col gap-1";
const HINT_CLASS = "text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]";

export function GlossaryFormPanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.glossarySection");
  const td = useTranslations("admin.data");
  const label = useAdminLabel();
  const { section, registerGlossaryTerm, glossary, glossaryWritable } = ctx;
  const [draft, setDraft] = useState<TermDraft>(EMPTY_DRAFT);
  const [keyTouched, setKeyTouched] = useState(false);
  const [aliasDraft, setAliasDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const duplicates = useMemo(
    () =>
      findGlossaryDuplicates({ key: draft.key, ko: draft.ko, en: draft.en, aliases: draft.aliases }, glossary ?? []),
    [draft.key, draft.ko, draft.en, draft.aliases, glossary],
  );

  if (section !== "glossary") return null;

  if (!glossaryWritable) {
    return (
      <section className="mt-6" aria-label={t("formAria")}>
        <h3>{t("formHeading")}</h3>
        <div role="note" className="mt-2 rounded border border-[color:var(--border)] p-3">
          <p className="font-semibold">{t("prodReadOnlyHeading")}</p>
          <p className={`${HINT_CLASS} mt-1`}>{t("prodReadOnlyBody")}</p>
        </div>
      </section>
    );
  }

  const patch = (next: Partial<TermDraft>) => setDraft((d) => ({ ...d, ...next }));
  const patchLocaleMap = (field: "definition" | "why_it_matters", code: string, value: string) =>
    setDraft((d) => ({ ...d, [field]: { ...d[field], [code]: value } }));
  const definitionMap = buildGlossaryLocaleMap(draft.definition);
  const whyMap = buildGlossaryLocaleMap(draft.why_it_matters);
  const suggested = suggestKey(draft.en);

  function commitAliasDraft() {
    if (!aliasDraft.trim()) return;
    patch({ aliases: addAliases(draft.aliases, aliasDraft) });
    setAliasDraft("");
  }

  function onAliasKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitAliasDraft();
    } else if (e.key === "Backspace" && !aliasDraft && draft.aliases.length) {
      patch({ aliases: draft.aliases.slice(0, -1) });
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const aliases = aliasDraft.trim() ? addAliases(draft.aliases, aliasDraft) : draft.aliases;
    const definition = buildGlossaryLocaleMap(draft.definition);
    const why_it_matters = buildGlossaryLocaleMap(draft.why_it_matters);
    // Active registry locales (ko, en) are required for the locale maps.
    if (!draft.key.trim() || !draft.ko.trim() || !draft.en.trim() || !definition.ko || !definition.en) {
      setError(td("errRequiredFields"));
      return;
    }
    if (!why_it_matters.ko || !why_it_matters.en) {
      setError(td("errWhyRequired"));
      return;
    }
    const overLimit = [
      draft.key,
      draft.ko,
      draft.en,
      ...Object.values(definition),
      ...Object.values(why_it_matters),
    ].some((value) => value.trim().length > GLOSSARY_FIELD_MAX_LENGTH);
    if (overLimit) {
      setError(td("errFieldTooLong", { max: GLOSSARY_FIELD_MAX_LENGTH }));
      return;
    }
    if (duplicates.length) {
      setError(t("submitBlockedDuplicate"));
      return;
    }
    setBusy(true);
    try {
      const res = await registerGlossaryTerm({
        key: draft.key.trim(),
        ko: draft.ko.trim(),
        en: draft.en.trim(),
        definition,
        why_it_matters,
        category: draft.category,
        owner: draft.owner,
        aliases,
      });
      setNotice(t("createdNotice", { key: res.key, file: res.file }));
      setDraft(EMPTY_DRAFT);
      setKeyTouched(false);
      setAliasDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : td("termCreateFailed"));
    } finally {
      setBusy(false);
    }
  }

  const fieldLabel = (field: GlossaryIdentityField) =>
    ({ key: t("fieldKey"), ko: t("fieldKo"), en: t("fieldEn"), alias: t("fieldAlias") })[field];

  return (
    <form className="mt-6 flex flex-col gap-6" onSubmit={onSubmit} aria-label={t("formAria")}>
      <div>
        <h3>{t("formHeading")}</h3>
        <p>{t("formNote")}</p>
      </div>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <section aria-label={t("groupIdentity")} className="flex flex-col gap-4">
          <h4>{t("groupIdentity")}</h4>

          <label className={FIELD_CLASS}>
            {t("labelEn")}
            <input
              type="text"
              value={draft.en}
              placeholder={t("placeholderEn")}
              maxLength={GLOSSARY_FIELD_MAX_LENGTH}
              onChange={(e) =>
                patch({ en: e.target.value, ...(keyTouched ? {} : { key: suggestKey(e.target.value) }) })
              }
              required
            />
          </label>

          <label className={FIELD_CLASS}>
            {t("labelKo")}
            <input
              type="text"
              value={draft.ko}
              placeholder={t("placeholderKo")}
              maxLength={GLOSSARY_FIELD_MAX_LENGTH}
              onChange={(e) => patch({ ko: e.target.value })}
              required
            />
          </label>

          <div className={FIELD_CLASS}>
            <label className={FIELD_CLASS}>
              {t("labelKey")}
              <input
                type="text"
                value={draft.key}
                maxLength={GLOSSARY_FIELD_MAX_LENGTH}
                onChange={(e) => {
                  setKeyTouched(true);
                  patch({ key: e.target.value });
                }}
                aria-describedby="glossary-key-hint"
                required
              />
            </label>
            <p id="glossary-key-hint" className={HINT_CLASS}>
              {t("keyHint")}
              {keyTouched && suggested && suggested !== draft.key && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setKeyTouched(false);
                    patch({ key: suggested });
                  }}
                >
                  {" "}
                  {t("keyResetSuggestion", { key: suggested })}
                </button>
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className={FIELD_CLASS}>
              {t("labelCategory")}
              <select value={draft.category} onChange={(e) => patch({ category: e.target.value })}>
                {GLOSSARY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {label("glossaryCategory", c)}
                  </option>
                ))}
              </select>
            </label>
            <label className={FIELD_CLASS}>
              {t("labelOwner")}
              <select value={draft.owner} onChange={(e) => patch({ owner: e.target.value })}>
                {GLOSSARY_OWNER_KEYS.map((o) => (
                  <option key={o} value={o}>
                    {label("govOwner", o)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={FIELD_CLASS}>
            <label className={FIELD_CLASS}>
              {t("labelAliases")}
              <input
                type="text"
                value={aliasDraft}
                onChange={(e) => setAliasDraft(e.target.value)}
                onKeyDown={onAliasKey}
                onBlur={commitAliasDraft}
                aria-describedby="glossary-alias-hint"
              />
            </label>
            <p id="glossary-alias-hint" className={HINT_CLASS}>
              {t("aliasHint")}
            </p>
            {draft.aliases.length > 0 && (
              <ul className="flex flex-wrap gap-2 list-none p-0" aria-label={t("aliasListAria")}>
                {draft.aliases.map((alias) => (
                  <li
                    key={alias}
                    className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2 py-0.5"
                  >
                    <span>{alias}</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-label={t("aliasRemoveAria", { alias: alias })}
                      onClick={() => patch({ aliases: draft.aliases.filter((a) => a !== alias) })}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-label={t("groupDefinition")} className="flex flex-col gap-4">
          <h4>{t("groupDefinition")}</h4>
          <p className={HINT_CLASS}>{t("localeMapNote")}</p>

          {GLOSSARY_FORM_LOCALES.map((loc) => (
            <fieldset key={loc.code} className={FIELD_CLASS}>
              <legend className="font-semibold">{t(loc.localeLabelKey)}</legend>
              <label className={FIELD_CLASS}>
                {t(loc.definitionLabelKey)}
                <textarea
                  value={draft.definition[loc.code] ?? ""}
                  onChange={(e) => patchLocaleMap("definition", loc.code, e.target.value)}
                  rows={4}
                  required={loc.required}
                  maxLength={GLOSSARY_FIELD_MAX_LENGTH}
                  lang={loc.code}
                />
              </label>
              <label className={FIELD_CLASS}>
                {t(loc.whyLabelKey)}
                <textarea
                  value={draft.why_it_matters[loc.code] ?? ""}
                  onChange={(e) => patchLocaleMap("why_it_matters", loc.code, e.target.value)}
                  rows={4}
                  required={loc.required}
                  maxLength={GLOSSARY_FIELD_MAX_LENGTH}
                  lang={loc.code}
                />
              </label>
            </fieldset>
          ))}
        </section>

        <div aria-live="polite" className="md:col-span-2">
          {duplicates.length > 0 ? (
            <div role="alert" className="rounded border border-[color:var(--red-fg)] p-3">
              <p className="font-semibold">⚠ {t("dupHeading")}</p>
              <ul className="mt-1 list-disc pl-5">
                {duplicates.map((d) => (
                  <li key={`${d.field}-${d.value}-${d.entryKey}`}>
                    {t("dupItem", {
                      field: fieldLabel(d.field),
                      value: d.value,
                      term: d.entryKey,
                      entryField: fieldLabel(d.entryField),
                    })}
                  </li>
                ))}
              </ul>
              <p className={`${HINT_CLASS} mt-1`}>{t("dupAdvice")}</p>
            </div>
          ) : (
            (draft.key || draft.ko || draft.en) && <p className={HINT_CLASS}>✓ {t("dupNone")}</p>
          )}
        </div>

        <section
          aria-label={t("previewHeading")}
          className="rounded border border-[color:var(--border)] p-3 md:col-span-2"
        >
          <h4>{t("previewHeading")}</h4>
          <p className={HINT_CLASS}>{t("previewHint")}</p>
          <div className="mt-2 flex flex-col gap-1">
            <p>
              <span className="border-b border-dotted border-current font-semibold">
                {draft.ko || t("previewEmptyTerm")}
              </span>
              {draft.en && <span className={HINT_CLASS}> · {draft.en}</span>}
            </p>
            {GLOSSARY_FORM_LOCALES.map((loc) => {
              const definition = definitionMap[loc.code] ?? "";
              const why = whyMap[loc.code] ?? "";
              if (!definition && !why) return null;
              return (
                <div key={loc.code} className="flex flex-col gap-1">
                  <p className={HINT_CLASS}>{t(loc.localeLabelKey)}</p>
                  <p lang={loc.code}>{definition || "—"}</p>
                  <p lang={loc.code}>
                    <strong>{t("previewWhy")}</strong> {why || "—"}
                  </p>
                </div>
              );
            })}
            {Object.keys(definitionMap).length === 0 && Object.keys(whyMap).length === 0 && <p>—</p>}
            <p className={HINT_CLASS}>
              {label("glossaryCategory", draft.category)} · {label("govOwner", draft.owner)}
              {draft.aliases.length > 0 && (
                <>
                  {" "}
                  · {t("fieldAlias")}: {draft.aliases.join(", ")}
                </>
              )}
            </p>
          </div>
        </section>

        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <div className="md:col-span-2">
          <button type="submit" className="btn-primary" disabled={busy || duplicates.length > 0}>
            {busy ? t("submitting") : t("submitButton")}
          </button>
        </div>
      </div>
    </form>
  );
}

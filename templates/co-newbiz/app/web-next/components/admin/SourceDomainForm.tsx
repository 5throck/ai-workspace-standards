"use client";

// Add/edit form for the S1 source-domain registry (/admin/source-domains).
// Rendered as a modal dialog (the parent mounts it only while `form` is
// non-null) with focus trap/Escape via useModalFocus and backdrop-click close.
// The parent owns the form values; validation and payload shaping live in
// lib/admin-source-domains.ts. Candidate prefill only fills this form — a
// person still has to review and submit it.
import { useId } from "react";
import { useTranslations } from "next-intl";
import type { SourceDomainFormValues, SourceDomainMarket } from "../../lib/admin-source-domains.ts";
import { useModalFocus } from "../../lib/use-modal-focus.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

export interface SourceDomainFormProps {
  form: SourceDomainFormValues;
  editingId: string | null;
  fromCandidate: boolean;
  categoryCodes: string[];
  labelCategory: (code: string) => string;
  saving: boolean;
  error: string | null;
  onChange: (next: SourceDomainFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function SourceDomainForm({
  form,
  editingId,
  fromCandidate,
  categoryCodes,
  labelCategory,
  saving,
  error,
  onChange,
  onSubmit,
  onCancel,
}: SourceDomainFormProps) {
  const t = useTranslations("admin.sourceDomains");
  const uid = useId().replace(/:/g, "");
  const { panelRef, onKeyDown } = useModalFocus(onCancel);

  function set<K extends keyof SourceDomainFormValues>(key: K, value: SourceDomainFormValues[K]) {
    onChange({ ...form, [key]: value });
  }

  function toggleMarket(market: SourceDomainMarket) {
    const has = form.markets.includes(market);
    set("markets", has ? form.markets.filter((m) => m !== market) : [...form.markets, market]);
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx (Esc/Tab handled by useModalFocus)
    <div className="modal-backdrop" onClick={onCancel} role="presentation" onKeyDown={onKeyDown}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop; keyboard handled on the backdrop */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-form-heading`}
        data-testid="source-domain-form"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={`${uid}-form-heading`} className="m-0">
            {editingId ? t("formEditHeading") : t("formAddHeading")}
          </h2>
        </div>
        {fromCandidate && <p className={`${small} ${muted} mt-1 mb-2`}>{t("formCandidateNote")}</p>}
        <form
          className="grid gap-3 mt-2"
          aria-label={editingId ? t("formEditHeading") : t("formAddHeading")}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {editingId ? (
            <p className={`${small} m-0`}>
              <span className="block mb-1">{t("fieldId")}</span>
              <code className="font-mono">{editingId}</code> <span className={muted}>{t("editNote")}</span>
            </p>
          ) : (
            <label className={small} htmlFor={`${uid}-id`}>
              <span className="block mb-1">{t("fieldId")}</span>
              <input
                id={`${uid}-id`}
                name="id"
                className="sizing-new-input w-full"
                value={form.id}
                onChange={(e) => set("id", e.target.value)}
              />
              <span className={`block ${muted}`}>{t("fieldIdHint")}</span>
            </label>
          )}

          <label className={small} htmlFor={`${uid}-name-ko`}>
            <span className="block mb-1">{t("fieldNameKo")}</span>
            <input
              id={`${uid}-name-ko`}
              name="name_ko"
              className="sizing-new-input w-full"
              value={form.name_ko}
              aria-required="true"
              onChange={(e) => set("name_ko", e.target.value)}
            />
          </label>

          <label className={small} htmlFor={`${uid}-name-en`}>
            <span className="block mb-1">{t("fieldNameEn")}</span>
            <input
              id={`${uid}-name-en`}
              name="name_en"
              className="sizing-new-input w-full"
              value={form.name_en}
              aria-required="true"
              onChange={(e) => set("name_en", e.target.value)}
            />
          </label>

          <label className={small} htmlFor={`${uid}-site-url`}>
            <span className="block mb-1">{t("fieldSiteUrl")}</span>
            <input
              id={`${uid}-site-url`}
              name="site_url"
              type="url"
              className="sizing-new-input w-full"
              value={form.site_url}
              onChange={(e) => set("site_url", e.target.value)}
            />
            <span className={`block ${muted}`}>{t("fieldSiteUrlHint")}</span>
          </label>

          <label className={small} htmlFor={`${uid}-domains`}>
            <span className="block mb-1">{t("fieldDomains")}</span>
            <textarea
              id={`${uid}-domains`}
              name="domains"
              className="sizing-new-input w-full"
              rows={3}
              value={form.domains}
              aria-required="true"
              onChange={(e) => set("domains", e.target.value)}
            />
            <span className={`block ${muted}`}>{t("fieldDomainsHint")}</span>
          </label>

          <label className={small} htmlFor={`${uid}-category`}>
            <span className="block mb-1">{t("fieldCategory")}</span>
            <select
              id={`${uid}-category`}
              name="category"
              className="sizing-new-input w-full"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {categoryCodes.map((code) => (
                <option key={code} value={code}>
                  {labelCategory(code)}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="border-0 p-0 m-0">
            <legend className={small}>{t("fieldMarkets")}</legend>
            <p className={`${small} ${muted} mt-0 mb-1`}>{t("fieldMarketsHint")}</p>
            <div className="flex flex-wrap gap-3">
              <label className={`${small} flex items-center gap-2`}>
                <input
                  type="checkbox"
                  name="markets"
                  value="domestic"
                  checked={form.markets.includes("domestic")}
                  onChange={() => toggleMarket("domestic")}
                />
                {t("marketDomestic")}
              </label>
              <label className={`${small} flex items-center gap-2`}>
                <input
                  type="checkbox"
                  name="markets"
                  value="global"
                  checked={form.markets.includes("global")}
                  onChange={() => toggleMarket("global")}
                />
                {t("marketGlobal")}
              </label>
            </div>
          </fieldset>

          <label className={small} htmlFor={`${uid}-priority`}>
            <span className="block mb-1">{t("fieldPriority")}</span>
            <select
              id={`${uid}-priority`}
              name="priority"
              className="sizing-new-input w-full"
              value={form.priority}
              onChange={(e) => set("priority", e.target.value as SourceDomainFormValues["priority"])}
            >
              <option value="1">{t("priority1")}</option>
              <option value="2">{t("priority2")}</option>
              <option value="3">{t("priority3")}</option>
            </select>
          </label>

          <label className={`${small} flex items-center gap-2`}>
            <input
              type="checkbox"
              name="active"
              checked={form.active}
              onChange={(e) => set("active", e.target.checked)}
            />
            {t("fieldActive")}
          </label>

          <label className={small} htmlFor={`${uid}-notes`}>
            <span className="block mb-1">{t("fieldNotes")}</span>
            <textarea
              id={`${uid}-notes`}
              name="notes"
              className="sizing-new-input w-full"
              rows={2}
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </label>

          {error && (
            <p role="alert" className={`${small} m-0 text-[color:var(--red-fg)]`}>
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary btn-sm" disabled={saving}>
              {saving ? t("saving") : editingId ? t("saveButton") : t("createButton")}
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={saving} onClick={onCancel}>
              {t("cancelButton")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { apiErrorText } from "../../../lib/training/admin-ui.ts";

/**
 * Localized API error text: resolves `errors.codes.<code>` in the active locale
 * and falls back to the server-provided message (or the caller's fallback).
 */
export function useApiErrorText(): (err: unknown, fallback: string) => string {
  const te = useTranslations("errors.codes");
  return useCallback(
    (err, fallback) =>
      apiErrorText(err, fallback, (code, values) =>
        te.has(code as never) ? te(code as never, values as never) : null,
      ),
    [te],
  );
}

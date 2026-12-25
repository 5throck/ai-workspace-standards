"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Me } from "./api.ts";

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (userId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get<Me>("/api/auth/me");
      setMe(res.data);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(
    async (userId: string, password: string) => {
      await api.post("/api/auth/login", { userId, password });
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout");
    setMe(null);
  }, []);

  return <AuthContext.Provider value={{ me, loading, login, logout, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/** Optional read for shared components that also render in server/static tests
 * without an AuthProvider (the server route stays authoritative). */
export function useOptionalAuth(): AuthState | null {
  return useContext(AuthContext);
}

/** User-facing auth error text. Codes resolve through the `errors.codes`
 * catalog when a translator is provided; the server message passes through
 * for codes that carry a more specific detail (e.g. locked). */
export function describeAuthError(err: unknown, translate?: (key: string, fallback: string) => string): string {
  const tr = (key: string, fallback: string): string => translate?.(key, fallback) ?? fallback;
  if (err instanceof ApiError) {
    switch (err.code) {
      case "invalid_credentials":
        return tr("invalid_credentials", "Invalid credentials.");
      case "pending_approval":
        return tr("pending_approval", "This account is waiting for administrator approval.");
      case "disabled":
        return tr("disabled", "This account is disabled.");
      case "locked":
        return err.message;
      default:
        return err.message;
    }
  }
  return tr("unknown_error", "The request could not be processed — retry shortly.");
}

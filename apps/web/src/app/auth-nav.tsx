'use client';

import { useEffect, useState } from 'react';
import {
  buildLogoutUrl,
  clearTokens,
  decodeJwtPayload,
  getAuthConfig,
  isTokenExpired,
  loadTokens,
  type TokenSet,
} from '@/lib/auth';

/** جزء الترويسة الخاص بالدخول/الخروج (يقرأ الجلسة من التخزين بعد التركيب). */
export function AuthNav() {
  const configured = Boolean(process.env.NEXT_PUBLIC_KEYCLOAK_URL);
  const [tokens, setTokens] = useState<TokenSet | null>(null);

  useEffect(() => {
    setTokens(loadTokens(window.sessionStorage));
  }, []);

  if (!configured) {
    return <span className="auth-hint">وضع التطوير</span>;
  }

  const signedIn = tokens !== null && !isTokenExpired(tokens);

  function logout() {
    const config = getAuthConfig(window.location.origin);
    clearTokens(window.sessionStorage);
    setTokens(null);
    window.location.href = config
      ? buildLogoutUrl(config, tokens?.idToken)
      : '/';
  }

  if (!signedIn) {
    return <a href="/login">تسجيل الدخول</a>;
  }

  const username = decodeJwtPayload(tokens.accessToken)?.preferred_username;

  return (
    <span className="auth-user">
      <span>{String(username ?? 'مستخدم')}</span>
      <button type="button" className="link-button" onClick={logout}>
        خروج
      </button>
    </span>
  );
}

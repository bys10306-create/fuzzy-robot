'use client';

import { useState } from 'react';
import {
  buildAuthorizeUrl,
  createCodeChallenge,
  getAuthConfig,
  randomString,
  savePendingAuth,
} from '@/lib/auth';

export default function LoginPage() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const configured = Boolean(process.env.NEXT_PUBLIC_KEYCLOAK_URL);

  async function login() {
    setError('');
    setBusy(true);
    try {
      const config = getAuthConfig(window.location.origin);
      if (!config) {
        throw new Error('Keycloak غير مُهيأ (NEXT_PUBLIC_KEYCLOAK_URL).');
      }
      const verifier = randomString();
      const state = randomString(24);
      savePendingAuth(window.sessionStorage, { state, verifier });
      window.location.href = buildAuthorizeUrl(config, {
        state,
        codeChallenge: await createCodeChallenge(verifier),
      });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <h1>تسجيل الدخول</h1>
      <p className="muted">
        الدخول عبر Keycloak (Authorization Code + PKCE). بيانات الحساب يديرها مدير
        الأكاديمية.
      </p>

      <section className="panel">
        {configured ? (
          <button
            className="button primary"
            type="button"
            onClick={() => void login()}
            disabled={busy}
          >
            {busy ? 'جارٍ التحويل…' : 'الدخول عبر Keycloak'}
          </button>
        ) : (
          <div className="notice">
            <strong>وضع التطوير:</strong> لم يُضبط{' '}
            <code>NEXT_PUBLIC_KEYCLOAK_URL</code>، لذا يعمل التطبيق بلا تسجيل
            دخول. شغّل Keycloak ثم أعد تشغيل الويب.
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    </main>
  );
}

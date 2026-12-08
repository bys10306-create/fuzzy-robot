'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  clearPendingAuth,
  exchangeCode,
  getAuthConfig,
  loadPendingAuth,
  saveTokens,
} from '@/lib/auth';

function CallbackHandler() {
  const params = useSearchParams();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    // يحمي من تنفيذ التأثير مرتين في وضع React الصارم.
    if (started.current) return;
    started.current = true;

    const code = params.get('code');
    const state = params.get('state');
    const pending = loadPendingAuth(window.sessionStorage);
    if (!code || !pending || pending.state !== state) {
      setError('طلب دخول غير صالح أو منتهٍ. أعد المحاولة من صفحة الدخول.');
      return;
    }

    const config = getAuthConfig(window.location.origin);
    if (!config) {
      setError('Keycloak غير مُهيأ.');
      return;
    }

    exchangeCode(config, code, pending.verifier)
      .then((tokens) => {
        saveTokens(window.sessionStorage, tokens);
        clearPendingAuth(window.sessionStorage);
        window.location.replace('/');
      })
      .catch((err: Error) => setError(err.message));
  }, [params]);

  return (
    <main className="shell">
      <h1>جارٍ إكمال تسجيل الدخول…</h1>
      {error && <p className="error">{error}</p>}
    </main>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <main className="shell">
          <p className="muted">جارٍ التحميل…</p>
        </main>
      }
    >
      <CallbackHandler />
    </Suspense>
  );
}

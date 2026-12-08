'use client';

import { useEffect, useState } from 'react';
import { apiFetch, DEFAULT_ACADEMY_ID } from '@/lib/api';

/**
 * جرس الإشعارات في الترويسة: عدد غير المقروء، يتحدّث كل 30 ثانية وعند
 * حدث `notifications-updated` (بعد تعليم إشعار كمقروء في صفحة الإشعارات).
 */
export function NotificationsBell() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () =>
      apiFetch<{ unreadCount: number }>(
        `/notifications?academyId=${encodeURIComponent(DEFAULT_ACADEMY_ID)}&unreadOnly=true`,
      )
        .then((data) => {
          if (active) setUnread(data.unreadCount);
        })
        .catch(() => {
          // لا نعطّل التطبيق إن فشل جلب الإشعارات.
        });

    void load();
    const timer = setInterval(load, 30_000);
    const onUpdate = () => void load();
    window.addEventListener('notifications-updated', onUpdate);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('notifications-updated', onUpdate);
    };
  }, []);

  return (
    <a href="/notifications">
      الإشعارات
      {unread > 0 && <span className="nav-count">{unread}</span>}
    </a>
  );
}

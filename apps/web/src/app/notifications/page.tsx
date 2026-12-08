'use client';

import { useEffect, useState } from 'react';
import {
  apiFetch,
  DEFAULT_ACADEMY_ID,
  type NotificationRecord,
} from '@/lib/api';

const KIND_LABELS: Record<string, string> = {
  injury_created: 'إصابة',
  injury_returned: 'عودة',
  analysis_done: 'تحليل',
  player_created: 'لاعب',
};

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load(onlyUnread: boolean) {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{
        notifications: NotificationRecord[];
        unreadCount: number;
      }>(
        `/notifications?academyId=${encodeURIComponent(DEFAULT_ACADEMY_ID)}${
          onlyUnread ? '&unreadOnly=true' : ''
        }`,
      );
      setItems(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(false);
  }, []);

  function notifyUpdated() {
    window.dispatchEvent(new Event('notifications-updated'));
  }

  async function markRead(id: string) {
    try {
      await apiFetch(`/notifications/${id}/read`, {
        method: 'POST',
        body: JSON.stringify({ academyId: DEFAULT_ACADEMY_ID }),
      });
      notifyUpdated();
      await load(unreadOnly);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function markAllRead() {
    try {
      await apiFetch('/notifications/read-all', {
        method: 'POST',
        body: JSON.stringify({ academyId: DEFAULT_ACADEMY_ID }),
      });
      notifyUpdated();
      await load(unreadOnly);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function toggleUnread() {
    const next = !unreadOnly;
    setUnreadOnly(next);
    void load(next);
  }

  return (
    <main className="shell">
      <h1>الإشعارات</h1>
      <p className="muted">
        أحداث الأكاديمية: إصابات جديدة، عودات للتدريب، واكتمال تحليلات الفيديو.
      </p>

      <section className="panel">
        <div className="form-actions" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`button ${unreadOnly ? 'primary' : ''}`}
            onClick={toggleUnread}
          >
            غير المقروء فقط ({unreadCount})
          </button>
          <button
            type="button"
            className="button"
            onClick={() => void markAllRead()}
            disabled={unreadCount === 0}
          >
            تعليم الكل كمقروء
          </button>
        </div>

        {loading ? (
          <p className="muted">جارٍ التحميل…</p>
        ) : error ? (
          <p className="error">{error}</p>
        ) : items.length === 0 ? (
          <p className="muted">
            {unreadOnly ? 'لا توجد إشعارات غير مقروءة.' : 'لا توجد إشعارات بعد.'}
          </p>
        ) : (
          <div className="alert-list">
            {items.map((notification) => (
              <article
                className={`alert-card ${notification.readAt ? '' : 'unread'}`}
                key={notification.id}
              >
                <div>
                  <strong>
                    {notification.link ? (
                      <a className="card-link" href={notification.link}>
                        {notification.title}
                      </a>
                    ) : (
                      notification.title
                    )}
                  </strong>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    {KIND_LABELS[notification.kind] ?? notification.kind}
                    {notification.body ? ` • ${notification.body}` : ''} •{' '}
                    {new Date(notification.createdAt).toLocaleString('ar')}
                  </p>
                </div>
                {notification.readAt ? (
                  <span className="muted">مقروء</span>
                ) : (
                  <button
                    type="button"
                    className="button"
                    onClick={() => void markRead(notification.id)}
                  >
                    تعليم كمقروء
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

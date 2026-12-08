'use client';

import { useEffect, useState } from 'react';
import {
  apiFetch,
  DEFAULT_ACADEMY_ID,
  type InjuryRecord,
  type LoadRecord,
  type MeasurementRecord,
  type Player,
} from '@/lib/api';
import {
  buildAcademyAlerts,
  SEVERITY_LABELS,
  type AcademyAlert,
  type AlertKind,
  type PlayerAlertData,
} from '@/lib/alerts';

const KIND_LABELS: Record<AlertKind, string> = {
  load_risk: 'حمل التدريب',
  injury: 'إصابة',
  phv: 'نمو ونضج',
};

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<AcademyAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const { players } = await apiFetch<{ players: Player[] }>(
          `/players?academyId=${encodeURIComponent(DEFAULT_ACADEMY_ID)}`,
        );
        const entries = await Promise.all(
          players.map(async (player) => {
            const [loadsData, injuriesData, measurementsData] = await Promise.all([
              apiFetch<{ loads: LoadRecord[] }>(`/players/${player.id}/loads`),
              apiFetch<{ injuries: InjuryRecord[] }>(`/players/${player.id}/injuries`),
              apiFetch<{ measurements: MeasurementRecord[] }>(
                `/players/${player.id}/measurements`,
              ),
            ]);
            const data: PlayerAlertData = {
              loads: loadsData.loads,
              injuries: injuriesData.injuries,
              measurements: measurementsData.measurements,
            };
            return [player.id, data] as const;
          }),
        );
        setAlerts(buildAcademyAlerts(players, Object.fromEntries(entries)));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  return (
    <main className="shell">
      <h1>التنبيهات الاستباقية</h1>
      <p className="muted">
        لاعبو الأكاديمية الذين يحتاجون انتباهًا الآن: خطر حمل مرتفع (ACWR)،
        إصابة نشطة، أو نافذة ذروة نمو (PHV).
      </p>

      <section className="panel">
        {loading ? (
          <p className="muted">جارٍ تجميع التنبيهات…</p>
        ) : error ? (
          <p className="error">{error}</p>
        ) : alerts.length === 0 ? (
          <p className="muted">
            لا توجد تنبيهات حالية. أضف أحمال تدريب أو قياسات نمو من ملفات اللاعبين
            لتظهر التحذيرات تلقائيًا.
          </p>
        ) : (
          <div className="alert-list">
            {alerts.map((alert) => (
              <article className="alert-card" key={alert.id}>
                <div>
                  <strong>
                    <a className="card-link" href={`/players/${alert.playerId}`}>
                      {alert.playerName}
                    </a>{' '}
                    — {alert.title}
                  </strong>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    {KIND_LABELS[alert.kind]} • {alert.detail}
                  </p>
                </div>
                <span className={`alert-severity zone-${alert.severity === 'critical' ? 'critical' : alert.severity === 'high' ? 'high' : alert.severity === 'warning' ? 'high' : 'low'}`}>
                  {SEVERITY_LABELS[alert.severity]}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

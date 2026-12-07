'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  apiFetch,
  clipUrl,
  thumbnailUrl,
  type Player,
  type PlayerSession,
} from '@/lib/api';

export default function PlayerFilePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [player, setPlayer] = useState<Player | null>(null);
  const [sessions, setSessions] = useState<PlayerSession[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [playerData, analysisData] = await Promise.all([
          apiFetch<{ player: Player }>(`/players/${id}`),
          apiFetch<{ sessions: PlayerSession[] }>(`/players/${id}/analysis`),
        ]);
        setPlayer(playerData.player);
        setSessions(analysisData.sessions);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    }
    if (id) void load();
  }, [id]);

  if (loading) {
    return (
      <main className="shell">
        <p className="muted">جارٍ تحميل ملف اللاعب…</p>
      </main>
    );
  }

  if (error || !player) {
    return (
      <main className="shell">
        <p className="error">{error || 'اللاعب غير موجود'}</p>
        <a className="button" href="/players">
          العودة للاعبين
        </a>
      </main>
    );
  }

  return (
    <main className="shell">
      <div className="hero" style={{ padding: 28 }}>
        <span className="badge">ملف اللاعب</span>
        <h1>
          {player.firstName} {player.lastName}
        </h1>
        <p>
          رقم القميص: <strong>{player.jerseyNumber}</strong>
          {player.team ? ` • الفريق: ${player.team}` : ''}
          {player.position ? ` • المركز: ${player.position}` : ''}
        </p>
      </div>

      {sessions.length === 0 ? (
        <section className="panel">
          <h2>لا توجد جلسات بعد</h2>
          <p className="muted">
            حلّل فيديو وعيّن أحد المسارات لهذا اللاعب ليظهر تقييمه ولقطاته هنا.
          </p>
          <a className="button primary" href="/analysis">
            تحليل فيديو جديد
          </a>
        </section>
      ) : (
        sessions.map((session) => {
          const playerData = session.players[0];
          const metrics = playerData?.metrics;
          return (
            <section className="panel" key={session.jobId}>
              <h2>جلسة {new Date(session.createdAt).toLocaleDateString('ar')}</h2>
              <p className="muted">{session.videoPath}</p>

              {metrics && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>متوسط السرعة</th>
                        <th>أقصى سرعة</th>
                        <th>المسافة</th>
                        <th>سبرنت</th>
                        <th>تمريرات</th>
                        <th>تسديدات</th>
                        <th>استحواذ</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{metrics.avgSpeedMps.toFixed(2)} m/s</td>
                        <td>{metrics.maxSpeedMps.toFixed(2)} m/s</td>
                        <td>{metrics.totalDistanceM.toFixed(1)} m</td>
                        <td>{metrics.sprintCount}</td>
                        <td>{metrics.passes}</td>
                        <td>{metrics.shots}</td>
                        <td>{metrics.possessionPct.toFixed(1)}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {playerData?.alerts && playerData.alerts.length > 0 && (
                <div className="notice">
                  <strong>تنبيهات:</strong>
                  <ul>
                    {playerData.alerts.map((alert, index) => (
                      <li key={`${alert.type}-${index}`}>
                        [{alert.severity}] {alert.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {session.clips.length > 0 ? (
                <div className="clip-grid">
                  {session.clips.map((clip) => (
                    <article className="clip" key={clip.key}>
                      <video
                        controls
                        preload="metadata"
                        poster={thumbnailUrl(clip.thumbnailKey) ?? undefined}
                        src={clipUrl(clip.key)}
                      />
                      <div className="clip-meta">
                        <span>{clip.eventType ?? 'لقطة'}</span>
                        <span>{clip.durationSec.toFixed(1)} ث</span>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="muted">لا توجد لقطات محفوظة لهذه الجلسة.</p>
              )}
            </section>
          );
        })
      )}
    </main>
  );
}

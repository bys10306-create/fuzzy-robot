'use client';

import { useEffect, useState } from 'react';
import { apiFetch, DEFAULT_ACADEMY_ID, type Player } from '@/lib/api';

export default function PlayersPage() {
  const [academyId, setAcademyId] = useState(DEFAULT_ACADEMY_ID);
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dob, setDob] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('10');
  const [team, setTeam] = useState('');
  const [position, setPosition] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ players: Player[] }>(
        `/players?academyId=${encodeURIComponent(academyId)}`,
      );
      setPlayers(data.players);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/players', {
        method: 'POST',
        body: JSON.stringify({
          academyId,
          firstName,
          lastName,
          dob,
          jerseyNumber: Number(jerseyNumber),
          team: team || undefined,
          position: position || undefined,
        }),
      });
      setFirstName('');
      setLastName('');
      setDob('');
      setSuccess('أُضيف اللاعب بنجاح.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="shell">
      <h1>اللاعبون</h1>
      <p className="muted">
        رقم القميص هو مفتاح ربط لقطات الفيديو باللاعب. سجّل الرقم الصحيح قبل التحليل.
      </p>

      <section className="panel">
        <h2>إضافة لاعب</h2>
        <form onSubmit={onSubmit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="academyId">معرّف الأكاديمية/المشروع</label>
              <input
                id="academyId"
                value={academyId}
                onChange={(e) => setAcademyId(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="firstName">الاسم الأول</label>
              <input
                id="firstName"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="lastName">اسم العائلة</label>
              <input
                id="lastName"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="dob">تاريخ الميلاد</label>
              <input
                id="dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="jerseyNumber">رقم القميص</label>
              <input
                id="jerseyNumber"
                type="number"
                min={0}
                max={99}
                value={jerseyNumber}
                onChange={(e) => setJerseyNumber(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="team">الفريق (اختياري)</label>
              <input id="team" value={team} onChange={(e) => setTeam(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="position">المركز (اختياري)</label>
              <input
                id="position"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="مهاجم / وسط / مدافع / حارس"
              />
            </div>
          </div>
          <div className="form-actions">
            <button className="button primary" type="submit">
              إضافة اللاعب
            </button>
            <button className="button" type="button" onClick={() => void load()}>
              تحديث القائمة
            </button>
          </div>
          {error && <p className="error">{error}</p>}
          {success && <p className="success">{success}</p>}
        </form>
      </section>

      <section className="panel">
        <h2>القائمة ({players.length})</h2>
        {loading ? (
          <p className="muted">جارٍ التحميل…</p>
        ) : players.length === 0 ? (
          <p className="muted">لا يوجد لاعبون بعد لهذا المشروع.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الرقم</th>
                  <th>الاسم</th>
                  <th>الفريق</th>
                  <th>المركز</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {players.map((player) => (
                  <tr key={player.id}>
                    <td>{player.jerseyNumber}</td>
                    <td>
                      {player.firstName} {player.lastName}
                    </td>
                    <td>{player.team ?? '—'}</td>
                    <td>{player.position ?? '—'}</td>
                    <td>
                      <a className="card-link" href={`/players/${player.id}`}>
                        ملف اللاعب ←
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

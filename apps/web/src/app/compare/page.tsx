'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  apiFetch,
  DEFAULT_ACADEMY_ID,
  type Player,
  type PlayerSummary,
} from '@/lib/api';
import { buildSummaryComparison, countAhead } from '@/lib/compare';

function format(value: number, unit: string): string {
  const digits = unit === 'م' ? 0 : unit === '%' ? 1 : 2;
  const text = value.toFixed(digits).replace(/\.0+$/, '');
  return unit ? `${text} ${unit}` : text;
}

export default function ComparePage() {
  const [academyId] = useState(DEFAULT_ACADEMY_ID);
  const [players, setPlayers] = useState<Player[]>([]);
  const [playerA, setPlayerA] = useState('');
  const [playerB, setPlayerB] = useState('');
  const [summaryA, setSummaryA] = useState<PlayerSummary | null>(null);
  const [summaryB, setSummaryB] = useState<PlayerSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ players: Player[] }>(
      `/players?academyId=${encodeURIComponent(academyId)}`,
    )
      .then((data) => setPlayers(data.players))
      .catch((err: Error) => setError(err.message));
  }, [academyId]);

  useEffect(() => {
    if (!playerA) {
      setSummaryA(null);
      return;
    }
    apiFetch<PlayerSummary>(`/players/${playerA}/summary`)
      .then(setSummaryA)
      .catch((err: Error) => setError(err.message));
  }, [playerA]);

  useEffect(() => {
    if (!playerB) {
      setSummaryB(null);
      return;
    }
    apiFetch<PlayerSummary>(`/players/${playerB}/summary`)
      .then(setSummaryB)
      .catch((err: Error) => setError(err.message));
  }, [playerB]);

  const rows = useMemo(
    () => buildSummaryComparison(summaryA, summaryB),
    [summaryA, summaryB],
  );
  const ahead = useMemo(() => countAhead(rows), [rows]);

  function name(id: string): string {
    const player = players.find((item) => item.id === id);
    return player ? `${player.firstName} ${player.lastName}` : '—';
  }

  const bothSelected = Boolean(playerA && playerB);
  const noSessions =
    bothSelected &&
    summaryA?.sessionCount === 0 &&
    summaryB?.sessionCount === 0;

  return (
    <main className="shell">
      <h1>مقارنة لاعبين</h1>
      <p className="muted">
        مقارنة مبنية على ملخّصات الجلسات المحفوظة لكل لاعب (نفس الأرقام التي في
        ملف اللاعب).
      </p>

      <section className="panel">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="playerA">اللاعب الأول</label>
            <select id="playerA" value={playerA} onChange={(e) => setPlayerA(e.target.value)}>
              <option value="">— اختر لاعبًا —</option>
              {players.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.jerseyNumber} — {player.firstName} {player.lastName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="playerB">اللاعب الثاني</label>
            <select id="playerB" value={playerB} onChange={(e) => setPlayerB(e.target.value)}>
              <option value="">— اختر لاعبًا —</option>
              {players.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.jerseyNumber} — {player.firstName} {player.lastName}
                </option>
              ))}
            </select>
          </div>
        </div>
        {players.length === 0 && (
          <p className="muted">
            لا يوجد لاعبون بعد. أضف لاعبين من <a className="card-link" href="/players">صفحة اللاعبين</a>.
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      {bothSelected && (
        <section className="panel">
          {noSessions ? (
            <p className="muted">لا توجد جلسات محفوظة لأي من اللاعبين بعد.</p>
          ) : rows.length === 0 ? (
            <p className="muted">لا توجد مقاييس مشتركة للمقارنة بعد.</p>
          ) : (
            <>
              <div className="cmp-score">
                <strong>{name(playerA)}</strong>
                <span>
                  {ahead.a} — {ahead.b}
                </span>
                <strong>{name(playerB)}</strong>
              </div>
              <p className="muted" style={{ textAlign: 'center' }}>
                عدد المقاييس المتقدَّم فيها كل لاعب
              </p>

              <div className="cmp-grid">
                <div className="cmp-head a">{name(playerA)}</div>
                <div className="cmp-head">المقياس</div>
                <div className="cmp-head b">{name(playerB)}</div>
                {rows.map((row) => (
                  <Fragment key={row.key}>
                    <div className="cmp-cell a">
                      <span className="cmp-bar" style={{ width: `${row.aNorm * 100}%` }} />
                      <span className="cmp-num">{format(row.a, row.unit)}</span>
                    </div>
                    <div className="cmp-cell label">{row.label}</div>
                    <div className="cmp-cell b">
                      <span className="cmp-bar" style={{ width: `${row.bNorm * 100}%` }} />
                      <span className="cmp-num">{format(row.b, row.unit)}</span>
                    </div>
                  </Fragment>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}

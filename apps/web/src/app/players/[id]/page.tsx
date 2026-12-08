'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  apiFetch,
  clipUrl,
  thumbnailUrl,
  type InjuryRecord,
  type LoadRecord,
  type MeasurementRecord,
  type Player,
  type PlayerSession,
  type PlayerSummary,
} from '@/lib/api';
import { scaleSeries, toPolyline } from '@/lib/chart';
import {
  daysOut,
  isOverdue,
  MECHANISM_LABELS,
  RTP_STAGE_LABELS,
  SEVERITY_LABELS,
  SIDE_LABELS,
  summarizeInjuries,
} from '@/lib/injuries';
import { buildLoadRisk } from '@/lib/loads';
import { buildMaturationView } from '@/lib/maturation';

function signed(value: number, digits = 1): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}`;
}

export default function PlayerFilePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [player, setPlayer] = useState<Player | null>(null);
  const [sessions, setSessions] = useState<PlayerSession[]>([]);
  const [summary, setSummary] = useState<PlayerSummary | null>(null);
  const [loads, setLoads] = useState<LoadRecord[]>([]);
  const [loadDate, setLoadDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [loadRpe, setLoadRpe] = useState('5');
  const [loadMinutes, setLoadMinutes] = useState('60');
  const [loadMessage, setLoadMessage] = useState('');
  const [injuries, setInjuries] = useState<InjuryRecord[]>([]);
  const [injuryDate, setInjuryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [injuryDiagnosis, setInjuryDiagnosis] = useState('');
  const [injuryLocation, setInjuryLocation] = useState('');
  const [injurySeverity, setInjurySeverity] = useState('moderate');
  const [injuryExpectedReturn, setInjuryExpectedReturn] = useState('');
  const [injurySide, setInjurySide] = useState('');
  const [injuryMechanism, setInjuryMechanism] = useState('');
  const [injuryRecurrence, setInjuryRecurrence] = useState(false);
  const [injuryNotes, setInjuryNotes] = useState('');
  const [injuryMessage, setInjuryMessage] = useState('');
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [measurementDate, setMeasurementDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [sittingHeightCm, setSittingHeightCm] = useState('');
  const [measurementMessage, setMeasurementMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [playerData, analysisData, summaryData, loadsData, injuriesData, measurementsData] =
          await Promise.all([
            apiFetch<{ player: Player }>(`/players/${id}`),
            apiFetch<{ sessions: PlayerSession[] }>(`/players/${id}/analysis`),
            apiFetch<PlayerSummary>(`/players/${id}/summary`),
            apiFetch<{ loads: LoadRecord[] }>(`/players/${id}/loads`),
            apiFetch<{ injuries: InjuryRecord[] }>(`/players/${id}/injuries`),
            apiFetch<{ measurements: MeasurementRecord[] }>(
              `/players/${id}/measurements`,
            ),
          ]);
        setPlayer(playerData.player);
        setSessions(analysisData.sessions);
        setSummary(summaryData);
        setLoads(loadsData.loads);
        setInjuries(injuriesData.injuries);
        setMeasurements(measurementsData.measurements);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    }
    if (id) void load();
  }, [id]);

  const risk = useMemo(() => buildLoadRisk(loads, id), [loads, id]);
  const injuryOverview = useMemo(() => summarizeInjuries(injuries), [injuries]);
  const maturation = useMemo(
    () => (player ? buildMaturationView(player, measurements) : null),
    [player, measurements],
  );

  async function addLoad(event: React.FormEvent) {    event.preventDefault();
    if (!player) return;
    setLoadMessage('');
    try {
      const data = await apiFetch<{ load: LoadRecord }>(`/players/${id}/loads`, {
        method: 'POST',
        body: JSON.stringify({
          academyId: player.academyId,
          date: loadDate,
          rpe: Number(loadRpe),
          durationMin: Number(loadMinutes),
        }),
      });
      setLoads((current) => [data.load, ...current]);
      setLoadMessage('أُضيف الحمل.');
    } catch (err) {
      setLoadMessage((err as Error).message);
    }
  }

  async function addInjury(event: React.FormEvent) {
    event.preventDefault();
    if (!player) return;
    setInjuryMessage('');
    try {
      const data = await apiFetch<{ injury: InjuryRecord }>(
        `/players/${id}/injuries`,
        {
          method: 'POST',
          body: JSON.stringify({
            academyId: player.academyId,
            diagnosis: injuryDiagnosis,
            onsetDate: injuryDate,
            bodyLocation: injuryLocation || undefined,
            severity: injurySeverity,
            expectedReturnDate: injuryExpectedReturn || undefined,
            side: injurySide || undefined,
            mechanism: injuryMechanism || undefined,
            isRecurrence: injuryRecurrence,
            notes: injuryNotes || undefined,
          }),
        },
      );
      setInjuries((current) => [data.injury, ...current]);
      setInjuryDiagnosis('');
      setInjuryNotes('');
      setInjuryRecurrence(false);
      setInjuryMessage('أُضيفت الإصابة.');
    } catch (err) {
      setInjuryMessage((err as Error).message);
    }
  }

  async function updateInjury(
    injuryId: string,
    patch: { rtpStage?: number; returnDate?: string },
  ) {
    setInjuryMessage('');
    try {
      const data = await apiFetch<{ injury: InjuryRecord }>(
        `/players/${id}/injuries/${injuryId}`,
        { method: 'PATCH', body: JSON.stringify(patch) },
      );
      setInjuries((current) =>
        current.map((injury) => (injury.id === injuryId ? data.injury : injury)),
      );
    } catch (err) {
      setInjuryMessage((err as Error).message);
    }
  }

  async function addMeasurement(event: React.FormEvent) {
    event.preventDefault();
    setMeasurementMessage('');
    try {
      const data = await apiFetch<{ measurement: MeasurementRecord }>(
        `/players/${id}/measurements`,
        {
          method: 'POST',
          body: JSON.stringify({
            measuredAt: measurementDate,
            heightCm: heightCm ? Number(heightCm) : undefined,
            weightKg: weightKg ? Number(weightKg) : undefined,
            sittingHeightCm: sittingHeightCm ? Number(sittingHeightCm) : undefined,
          }),
        },
      );
      setMeasurements((current) => [data.measurement, ...current]);
      setHeightCm('');
      setWeightKg('');
      setSittingHeightCm('');
      setMeasurementMessage('أُضيف القياس.');
    } catch (err) {
      setMeasurementMessage((err as Error).message);
    }
  }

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

      {summary && summary.sessionCount > 0 && summary.totals && summary.averages && summary.peaks && (
        <section className="panel">
          <h2>الملخّص الطولي ({summary.sessionCount} جلسة)</h2>
          <div className="stat-grid">
            <div className="stat">
              <span>إجمالي المسافة</span>
              <strong>{summary.totals.distanceM.toFixed(0)} م</strong>
            </div>
            <div className="stat">
              <span>متوسط السرعة</span>
              <strong>{summary.averages.avgSpeedMps.toFixed(2)} م/ث</strong>
            </div>
            <div className="stat">
              <span>أقصى سرعة</span>
              <strong>{summary.peaks.maxSpeedMps.toFixed(2)} م/ث</strong>
            </div>
            <div className="stat">
              <span>السبرنتات</span>
              <strong>{summary.totals.sprints}</strong>
            </div>
            <div className="stat">
              <span>التمريرات</span>
              <strong>{summary.totals.passes}</strong>
            </div>
            <div className="stat">
              <span>التسديدات</span>
              <strong>{summary.totals.shots}</strong>
            </div>
            <div className="stat">
              <span>الاستحواذ (متوسط)</span>
              <strong>{summary.averages.possessionPct.toFixed(1)}%</strong>
            </div>
            <div className="stat">
              <span>اللمسات/الركلات</span>
              <strong>{summary.totals.kicks}</strong>
            </div>
          </div>
          {summary.trend && (
            <p className="muted" style={{ marginTop: 14 }}>
              مقارنة بالجلسة السابقة: أقصى سرعة {signed(summary.trend.maxSpeedDelta, 2)} م/ث •
              المسافة {signed(summary.trend.distanceDelta, 1)} م
            </p>
          )}
        </section>
      )}

      <section className="panel">
        <h2>أحمال التدريب وخطر الإصابة</h2>
        {risk ? (
          <>
            <div className="stat-grid">
              <div className="stat">
                <span>ACWR</span>
                <strong>{risk.acwr?.toFixed(2) ?? '—'}</strong>
              </div>
              <div className="stat">
                <span>المنطقة</span>
                <strong className={`zone-${risk.zone ?? 'none'}`}>{risk.zoneLabel}</strong>
              </div>
              <div className="stat">
                <span>حمل الأسبوع</span>
                <strong>{risk.weeklyLoad}</strong>
              </div>
              <div className="stat">
                <span>الرتابة</span>
                <strong>{risk.monotony.toFixed(2)}</strong>
              </div>
              <div className="stat">
                <span>الإجهاد</span>
                <strong>{risk.strain.toFixed(0)}</strong>
              </div>
              <div className="stat">
                <span>مستوى الخطر</span>
                <strong className={`zone-${risk.riskLevel}`}>{risk.riskLabel}</strong>
              </div>
            </div>
            {risk.factors.length > 0 && (
              <ul className="muted" style={{ marginTop: 10 }}>
                {risk.factors.map((factor) => (
                  <li key={factor}>{factor}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="muted">
            أدخل أحمال التدريب (RPE × الدقائق) لحساب ACWR وخطر الإصابة.
          </p>
        )}

        <form onSubmit={addLoad} style={{ marginTop: 16 }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="loadDate">التاريخ</label>
              <input
                id="loadDate"
                type="date"
                value={loadDate}
                onChange={(e) => setLoadDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="loadRpe">RPE (1–10)</label>
              <input
                id="loadRpe"
                type="number"
                min={1}
                max={10}
                value={loadRpe}
                onChange={(e) => setLoadRpe(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="loadMinutes">الدقائق</label>
              <input
                id="loadMinutes"
                type="number"
                min={1}
                max={600}
                value={loadMinutes}
                onChange={(e) => setLoadMinutes(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="form-actions">
            <button className="button primary" type="submit">
              أضف الحمل
            </button>
            {loadMessage && <span className="muted">{loadMessage}</span>}
          </div>
        </form>

        {loads.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>RPE</th>
                  <th>الدقائق</th>
                  <th>الحمل</th>
                </tr>
              </thead>
              <tbody>
                {loads.slice(0, 10).map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.date}</td>
                    <td>{entry.rpe}</td>
                    <td>{entry.durationMin}</td>
                    <td>{entry.load}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>الإصابات والعودة للتدريب (RTP)</h2>
        <div className="stat-grid">
          <div className="stat">
            <span>إصابات نشطة</span>
            <strong className={injuryOverview.active > 0 ? 'zone-high' : ''}>
              {injuryOverview.active}
            </strong>
          </div>
          <div className="stat">
            <span>إجمالي الإصابات</span>
            <strong>{injuryOverview.total}</strong>
          </div>
          <div className="stat">
            <span>إجمالي أيام الغياب</span>
            <strong>{injuryOverview.totalDaysLost}</strong>
          </div>
          <div className="stat">
            <span>متوسط أيام الغياب</span>
            <strong>{injuryOverview.avgDaysLost}</strong>
          </div>
          <div className="stat">
            <span>أكثر موضع إصابة</span>
            <strong>{injuryOverview.topLocation ?? '—'}</strong>
          </div>
        </div>

        <form onSubmit={addInjury} style={{ marginTop: 16 }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="injuryDate">تاريخ الإصابة</label>
              <input
                id="injuryDate"
                type="date"
                value={injuryDate}
                onChange={(e) => setInjuryDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="injuryDiagnosis">التشخيص</label>
              <input
                id="injuryDiagnosis"
                value={injuryDiagnosis}
                onChange={(e) => setInjuryDiagnosis(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="injuryLocation">الموضع (اختياري)</label>
              <input
                id="injuryLocation"
                placeholder="هامسترنغ / كاحل / ركبة…"
                value={injuryLocation}
                onChange={(e) => setInjuryLocation(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="injurySeverity">الشدة</label>
              <select
                id="injurySeverity"
                value={injurySeverity}
                onChange={(e) => setInjurySeverity(e.target.value)}
              >
                {Object.entries(SEVERITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="injuryExpectedReturn">العودة المتوقعة (اختياري)</label>
              <input
                id="injuryExpectedReturn"
                type="date"
                value={injuryExpectedReturn}
                onChange={(e) => setInjuryExpectedReturn(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="injurySide">الجهة (اختياري)</label>
              <select
                id="injurySide"
                value={injurySide}
                onChange={(e) => setInjurySide(e.target.value)}
              >
                <option value="">—</option>
                <option value="left">يسار</option>
                <option value="right">يمين</option>
                <option value="bilateral">ثنائي</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="injuryMechanism">الآلية (اختياري)</label>
              <select
                id="injuryMechanism"
                value={injuryMechanism}
                onChange={(e) => setInjuryMechanism(e.target.value)}
              >
                <option value="">—</option>
                <option value="non_contact">غير تلامسي</option>
                <option value="contact">تلامسي</option>
                <option value="overuse">إفراط استخدام</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="injuryNotes">ملاحظات (اختياري)</label>
              <input
                id="injuryNotes"
                value={injuryNotes}
                onChange={(e) => setInjuryNotes(e.target.value)}
              />
            </div>
          </div>
          <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={injuryRecurrence}
              onChange={(e) => setInjuryRecurrence(e.target.checked)}
            />
            إصابة متكررة (نفس الموضع سابقًا)
          </label>
          <div className="form-actions">
            <button className="button primary" type="submit">
              أضف الإصابة
            </button>
            {injuryMessage && <span className="muted">{injuryMessage}</span>}
          </div>
        </form>

        {injuries.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>العودة المتوقعة</th>
                  <th>التشخيص</th>
                  <th>الشدة</th>
                  <th>RTP</th>
                  <th>العودة</th>
                  <th>أيام الغياب</th>
                </tr>
              </thead>
              <tbody>
                {injuries.map((injury) => (
                  <tr key={injury.id}>
                    <td>{injury.onsetDate}</td>
                    <td>
                      {injury.expectedReturnDate ?? '—'}
                      {isOverdue(injury) && (
                        <span className="zone-critical"> • متأخرة</span>
                      )}
                    </td>
                    <td title={injury.notes ?? undefined}>
                      {injury.diagnosis}
                      {injury.bodyLocation ? ` — ${injury.bodyLocation}` : ''}
                      {injury.side ? ` (${SIDE_LABELS[injury.side] ?? injury.side})` : ''}
                      {injury.mechanism
                        ? ` • ${MECHANISM_LABELS[injury.mechanism] ?? injury.mechanism}`
                        : ''}
                      {injury.isRecurrence && (
                        <span className="zone-high"> • متكررة</span>
                      )}
                    </td>
                    <td>
                      {injury.severity
                        ? (SEVERITY_LABELS[injury.severity] ?? injury.severity)
                        : '—'}
                    </td>
                    <td>
                      <select
                        value={injury.rtpStage}
                        onChange={(e) =>
                          void updateInjury(injury.id, {
                            rtpStage: Number(e.target.value),
                          })
                        }
                      >
                        {RTP_STAGE_LABELS.map((label, stage) => (
                          <option key={stage} value={stage}>
                            {stage} — {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {injury.returnDate ?? (
                        <button
                          type="button"
                          className="button"
                          onClick={() =>
                            void updateInjury(injury.id, {
                              rtpStage: 5,
                              returnDate: new Date().toISOString().slice(0, 10),
                            })
                          }
                        >
                          تسجيل العودة اليوم
                        </button>
                      )}
                    </td>
                    <td>{daysOut(injury) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>النمو والنضج البيولوجي (PHV)</h2>
        {maturation ? (
          <>
            <div className="stat-grid">
              <div className="stat">
                <span>العمر</span>
                <strong>{maturation.ageYears.toFixed(1)} سنة</strong>
              </div>
              <div className="stat">
                <span>فرق النضج عن PHV</span>
                <strong>{maturation.offsetYears.toFixed(2)} سنة</strong>
              </div>
              <div className="stat">
                <span>المنطقة</span>
                <strong
                  className={`zone-${
                    maturation.zone === 'pre_phv'
                      ? 'low'
                      : maturation.zone === 'phv_window'
                        ? 'high'
                        : 'moderate'
                  }`}
                >
                  {maturation.zoneLabel}
                </strong>
              </div>
              <div className="stat">
                <span>تعديل الحمل الموصى به</span>
                <strong>{maturation.loadPercent}%</strong>
              </div>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              آخر قياس: {maturation.measurement.measuredAt} (طول{' '}
              {maturation.measurement.heightCm} سم، وزن{' '}
              {maturation.measurement.weightKg} كغ، جلوس{' '}
              {maturation.measurement.sittingHeightCm} سم). المعادلة الحالية للذكور
              (Mirwald) — توصية استرشادية وليست وصفة طبية.
            </p>
          </>
        ) : (
          <p className="muted">
            أدخل قياسًا كاملًا (طول + طول جلوس + وزن) لحساب النضج وتوصية الحمل.
          </p>
        )}

        <form onSubmit={addMeasurement} style={{ marginTop: 16 }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="measureDate">تاريخ القياس</label>
              <input
                id="measureDate"
                type="date"
                value={measurementDate}
                onChange={(e) => setMeasurementDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="heightCm">الطول (سم)</label>
              <input
                id="heightCm"
                type="number"
                min={50}
                max={250}
                step="0.1"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="weightKg">الوزن (كغ)</label>
              <input
                id="weightKg"
                type="number"
                min={10}
                max={250}
                step="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sittingHeight">طول الجلوس (سم)</label>
              <input
                id="sittingHeight"
                type="number"
                min={30}
                max={150}
                step="0.1"
                value={sittingHeightCm}
                onChange={(e) => setSittingHeightCm(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="form-actions">
            <button className="button primary" type="submit">
              أضف القياس
            </button>
            {measurementMessage && <span className="muted">{measurementMessage}</span>}
          </div>
        </form>

        {measurements.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>الطول</th>
                  <th>الوزن</th>
                  <th>طول الجلوس</th>
                  <th>BMI</th>
                </tr>
              </thead>
              <tbody>
                {measurements.slice(0, 10).map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.measuredAt}</td>
                    <td>{entry.heightCm ?? '—'}</td>
                    <td>{entry.weightKg ?? '—'}</td>
                    <td>{entry.sittingHeightCm ?? '—'}</td>
                    <td>{entry.bmi ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {sessions.length > 1 &&
        (() => {
          const ordered = [...sessions].reverse(); // الأقدم أولًا
          const speeds = ordered.map((s) => s.players[0]?.metrics.maxSpeedMps ?? 0);
          const distances = ordered.map((s) => s.players[0]?.metrics.totalDistanceM ?? 0);
          return (
            <section className="panel">
              <h2>تطوّر الجلسات</h2>
              <Sparkline values={speeds} label="أقصى سرعة" unit="م/ث" color="var(--accent)" />
              <Sparkline values={distances} label="المسافة" unit="م" color="#4aa3ff" />
            </section>
          );
        })()}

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

/** خط زمني صغير لقيم جلسات متتالية (SVG بلا مكتبات). */
function Sparkline({
  values,
  label,
  unit,
  color,
}: {
  values: number[];
  label: string;
  unit: string;
  color: string;
}) {
  const points = scaleSeries(values, 320, 60);
  if (points.length === 0) return null;
  const latest = values[values.length - 1] ?? 0;

  return (
    <div className="spark">
      <div className="spark-head">
        <span>{label}</span>
        <span className="muted">
          {latest.toFixed(1)} {unit}
        </span>
      </div>
      <svg viewBox="0 0 320 60" role="img" aria-label={label}>
        <polyline
          fill="none"
          stroke={color}
          strokeWidth={2}
          points={toPolyline(points)}
        />
        {points.map((point, index) => (
          <circle key={index} cx={point.x} cy={point.y} r={2.5} fill={color} />
        ))}
      </svg>
    </div>
  );
}

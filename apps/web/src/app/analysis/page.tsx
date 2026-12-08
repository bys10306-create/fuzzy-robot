'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { VisionSessionResult } from '@faa/contracts';
import {
  apiFetch,
  clipUrl,
  DEFAULT_ACADEMY_ID,
  thumbnailUrl,
  uploadVideo,
  type AnalysisJob,
  type Player,
} from '@/lib/api';
import {
  CALIBRATION_ORDER_HINT,
  buildCalibration,
  toVideoPoint,
  type CalibrationPoint,
} from '@/lib/calibration';

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export default function AnalysisPage() {
  const [academyId, setAcademyId] = useState(DEFAULT_ACADEMY_ID);
  const [videoPath, setVideoPath] = useState('data/soccer.mp4');
  const [extractClips, setExtractClips] = useState(true);
  const [jerseyOcr, setJerseyOcr] = useState(false);

  const [job, setJob] = useState<AnalysisJob | null>(null);
  const [result, setResult] = useState<VisionSessionResult | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [uploading, setUploading] = useState(false);

  // معايرة الملعب: 4 نقاط على معاينة الفيديو المحلي.
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null);
  const [points, setPoints] = useState<CalibrationPoint[]>([]);
  const [pitchLength, setPitchLength] = useState('105');
  const [pitchWidth, setPitchWidth] = useState('68');

  useEffect(() => {
    if (!file) {
      setVideoUrl(null);
      setVideoSize(null);
      setPoints([]);
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    setVideoSize(null);
    setPoints([]);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    apiFetch<{ players: Player[] }>(
      `/players?academyId=${encodeURIComponent(academyId)}`,
    )
      .then((data) => setPlayers(data.players))
      .catch((err: Error) => setError(err.message));
  }, [academyId]);

  const jobId = job?.id;
  const status = job?.status;

  useEffect(() => {
    if (!jobId || !status || TERMINAL.has(status)) return;

    const timer = setInterval(async () => {
      try {
        const data = await apiFetch<{ job: AnalysisJob }>(`/analysis-jobs/${jobId}`);
        setJob(data.job);
        if (data.job.status === 'done') {
          const payload = await apiFetch<{ result: VisionSessionResult }>(
            `/analysis-jobs/${jobId}/result`,
          );
          setResult(payload.result);
        }
        if (data.job.status === 'failed') {
          setError(data.job.error ?? 'فشل التحليل');
        }
      } catch (err) {
        setError((err as Error).message);
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [jobId, status]);

  async function startAnalysis(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (points.length > 0 && points.length !== 4) {
      setError('أكمل 4 نقاط للمعايرة أو أعد تعيينها.');
      return;
    }
    const calibration = buildCalibration(
      points,
      Number(pitchLength),
      Number(pitchWidth),
    );
    setStarting(true);
    try {
      let path = videoPath;
      if (file) {
        setUploading(true);
        const uploaded = await uploadVideo(file);
        path = uploaded.video.videoPath;
        setVideoPath(path);
      }
      const data = await apiFetch<{ job: AnalysisJob }>('/analysis-jobs', {
        method: 'POST',
        body: JSON.stringify({
          academyId,
          videoPath: path,
          extractClips,
          jerseyOcr,
          calibration,
        }),
      });
      setJob(data.job);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      setStarting(false);
    }
  }

  function handleVideoClick(event: React.MouseEvent<HTMLVideoElement>) {
    const video = videoRef.current;
    if (!video || !videoSize || points.length >= 4) return;
    const rect = video.getBoundingClientRect();
    const point = toVideoPoint(
      event.clientX,
      event.clientY,
      rect,
      videoSize.width,
      videoSize.height,
    );
    setPoints((current) => [...current, point]);
  }

  async function assign(trackId: number, playerId: string) {
    if (!jobId) return;
    setError('');
    try {
      const data = await apiFetch<{ result: VisionSessionResult }>(
        `/analysis-jobs/${jobId}/tracks/${trackId}/assign`,
        { method: 'POST', body: JSON.stringify({ playerId }) },
      );
      setResult(data.result);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const playerById = useMemo(
    () => new Map(players.map((player) => [player.id, player])),
    [players],
  );

  return (
    <main className="shell">
      <h1>تحليل فيديو مسجّل</h1>
      <p className="muted">
        ارفع ملف فيديو من جهازك، أو أدخل مسار ملف موجود على خادم الرؤية (مثال:{' '}
        <code>data/soccer.mp4</code>). المعالجة تعمل في الخلفية، ويمكنك متابعة
        التقدّم هنا.
      </p>

      <section className="panel">
        <form onSubmit={startAnalysis}>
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
            <div className="field" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="videoFile">ملف فيديو من الجهاز (اختياري)</label>
              <input
                id="videoFile"
                type="file"
                accept="video/*,.mkv,.avi"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {file && (
                <span className="muted">
                  سيُرفع: {file.name} ({(file.size / (1024 * 1024)).toFixed(1)} MB)
                </span>
              )}
            </div>
            <div className="field" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="videoPath">مسار الفيديو</label>
              <input
                id="videoPath"
                value={videoPath}
                onChange={(e) => setVideoPath(e.target.value)}
                required
              />
            </div>
          </div>

          {file && videoUrl && (
            <div className="calibration-block">
              <h3>معايرة الملعب (اختياري)</h3>
              <p className="muted">
                انقر أربع زوايا أرضية للملعب على الفيديو بالترتيب الدائري. تتحسّن
                دقة السرعة والمسافة عند المعايرة.
              </p>
              <ol className="hint-list">
                {CALIBRATION_ORDER_HINT.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ol>
              <div className="video-wrap">
                <video
                  ref={videoRef}
                  src={videoUrl}
                  controls
                  muted
                  playsInline
                  onLoadedMetadata={(e) =>
                    setVideoSize({
                      width: e.currentTarget.videoWidth,
                      height: e.currentTarget.videoHeight,
                    })
                  }
                  onClick={handleVideoClick}
                />
                {videoSize &&
                  points.map((point, index) => (
                    <span
                      key={`${point.x}-${point.y}-${index}`}
                      className="point-marker"
                      style={{
                        left: `${(point.x / videoSize.width) * 100}%`,
                        top: `${(point.y / videoSize.height) * 100}%`,
                      }}
                    >
                      {index + 1}
                    </span>
                  ))}
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="pitchLength">طول الملعب (م)</label>
                  <input
                    id="pitchLength"
                    type="number"
                    min={1}
                    value={pitchLength}
                    onChange={(e) => setPitchLength(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="pitchWidth">عرض الملعب (م)</label>
                  <input
                    id="pitchWidth"
                    type="number"
                    min={1}
                    value={pitchWidth}
                    onChange={(e) => setPitchWidth(e.target.value)}
                  />
                </div>
                <div className="field" style={{ justifyContent: 'end' }}>
                  <button
                    type="button"
                    className="button"
                    onClick={() => setPoints([])}
                  >
                    إعادة النقاط ({points.length}/4)
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="form-actions">
            <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={extractClips}
                onChange={(e) => setExtractClips(e.target.checked)}
              />
              قصّ اللقطات تلقائيًا
            </label>
            <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={jerseyOcr}
                onChange={(e) => setJerseyOcr(e.target.checked)}
              />
              قراءة أرقام القمصان (OCR)
            </label>
            <button className="button primary" type="submit" disabled={starting || uploading}>
              {uploading ? 'جارٍ الرفع…' : starting ? 'جارٍ الإنشاء…' : 'ابدأ التحليل'}
            </button>
          </div>
          {error && <p className="error">{error}</p>}
        </form>
      </section>

      {job && (
        <section className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <h2 style={{ margin: 0 }}>المهمة {job.id.slice(0, 8)}</h2>
            <span className={`badge-status ${job.status === 'failed' ? 'failed' : ''}`}>
              {job.status} — {job.progress}%
            </span>
          </div>
          <div className="progress">
            <span style={{ width: `${job.progress}%` }} />
          </div>
          {job.error && <p className="error">{job.error}</p>}
        </section>
      )}

      {result && (
        <>
          <section className="panel">
            <h2>نتيجة الجلسة</h2>
            <p className="muted">
              المدة: {result.source.durationSec.toFixed(1)} ثانية • المعايرة:{' '}
              {result.calibration.method}
              {result.calibration.pixelsPerMeter
                ? ` (${result.calibration.pixelsPerMeter.toFixed(1)} بكسل/م)`
                : ''}
            </p>
            {result.warnings.length > 0 && (
              <div className="notice">
                <strong>ملاحظات:</strong>
                <ul>
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>المسار</th>
                    <th>الفريق</th>
                    <th>رقم القميص</th>
                    <th>السرعة القصوى</th>
                    <th>المسافة</th>
                    <th>سبرنت</th>
                    <th>تمريرات</th>
                    <th>تنبيهات</th>
                    <th>اللاعب</th>
                  </tr>
                </thead>
                <tbody>
                  {result.players.map((player) => (
                    <tr key={player.trackId}>
                      <td>#{player.trackId}</td>
                      <td>{player.team ?? '—'}</td>
                      <td>{player.jerseyNumber ?? '—'}</td>
                      <td>{player.metrics.maxSpeedMps.toFixed(2)} m/s</td>
                      <td>{player.metrics.totalDistanceM.toFixed(1)} m</td>
                      <td>{player.metrics.sprintCount}</td>
                      <td>{player.metrics.passes}</td>
                      <td>{player.alerts.length}</td>
                      <td>
                        <select
                          value={player.playerId ?? ''}
                          onChange={(e) => void assign(player.trackId, e.target.value)}
                        >
                          <option value="">— اختر لاعبًا —</option>
                          {players.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.jerseyNumber} — {option.firstName} {option.lastName}
                            </option>
                          ))}
                        </select>
                        {player.playerId && (
                          <a
                            className="card-link"
                            href={`/players/${player.playerId}`}
                            style={{ marginInlineStart: 8 }}
                          >
                            الملف ←
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>اللقطات المقترحة ({result.clips.length})</h2>
            {result.clips.length === 0 ? (
              <p className="muted">لم تُنتج لقطات لهذه الجلسة.</p>
            ) : (
              <div className="clip-grid">
                {result.clips.map((clip) => {
                  const owner = clip.playerId ? playerById.get(clip.playerId) : undefined;
                  return (
                    <article className="clip" key={clip.key}>
                      <video
                        controls
                        preload="metadata"
                        poster={thumbnailUrl(clip.thumbnailKey) ?? undefined}
                        src={clipUrl(clip.key)}
                      />
                      <div className="clip-meta">
                        <span>
                          {clip.eventType ?? 'لقطة'} • مسار #{clip.trackId ?? '?'}
                        </span>
                        <span>{owner ? `${owner.firstName} ${owner.lastName}` : 'غير معيّنة'}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

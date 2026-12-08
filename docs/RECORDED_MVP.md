# مسار الفيديو المسجّل (Recorded MVP)

هذا المستند يصف أول شريحة عمودية مكتملة في المنتج:

> **فيديو مسجّل → تحليل → لاعبون → مقاييس + لقطات → ملف اللاعب**

البثّ المباشر **غير داخل** في هذه المرحلة. راجع القرار في
[`DEVELOPMENT_PLAN.md`](DEVELOPMENT_PLAN.md#45-قرار-تنفيذي-معتمد-الفيديو-المسجّل-أولًا-recorded-first).

---

## 1. المكوّنات

| المكوّن | المسار | الدور |
|---|---|---|
| خدمة الرؤية | `services/vision` | تحليل الفيديو، قصّ اللقطات، إنتاج `VisionSessionResult` |
| API | `apps/api` | إدارة اللاعبين، مهام التحليل، تعيين المسارات، ملف اللاعب |
| Web | `apps/web` | واجهات عربية RTL: اللاعبون، تحليل جديد، ملف اللاعب |
| العقد | `libs/contracts/src/vision.ts` + `src/contracts/session_result.py` | الشكل الوحيد لنتيجة الجلسة |
| قاعدة البيانات | `init-sql/02_analysis.sql` | جداول `analysis_job`, `session_track`, وربط اللقطات باللاعب |

> **ملاحظة:** متاجر API (اللاعبون والمهام) تحفظ في Postgres عند ضبط
> `DATABASE_URL`، وإلا تعمل في الذاكرة. خدمة الرؤية ما زالت تخزّن المهام في
> الذاكرة حتى ربط الطابور (Redis).

---

## 2. التدفّق

```
Web: POST /analysis-jobs { academyId, videoPath }
        ↓
API: ينشئ مهمة (UUID) → POST vision /analyze
        ↓
Vision: يفتح الفيديو → YOLOv8 + تتبّع → مقاييس
        ↓
Vision: يقصّ لقطات حول الأحداث → data/clips/{jobId}/*.mp4
        ↓
Vision: يبني VisionSessionResult → يخزّنه في الذاكرة
        ↓
API: يستعلم الحالة/النتيجة عند الطلب (poll)
        ↓
Web: يعرض المسارات → المدرب يعيّن كل مسار للاعب
        ↓
ملف اللاعب: المقاييس + اللقطات + التنبيهات
```

---

## 3. واجهات API

### خدمة الرؤية (منفذ 8000)

| الطريقة | المسار | الوصف |
|---|---|---|
| GET | `/health` | فحص الحياة |
| GET | `/version` | الإصدار والوضع (`recorded`) |
| GET | `/schema/vision-session-result` | JSON Schema للعقد |
| POST | `/analyze` | إنشاء مهمة تحليل |
| GET | `/jobs/{id}` | حالة المهمة وتقدّمها |
| GET | `/jobs/{id}/result` | النتيجة الكاملة |
| POST | `/jobs/{id}/cancel` | إلغاء |
| GET | `/clips/{jobId}/{filename}` | تقديم مقطع/صورة مصغّرة |

مثال طلب:

```json
{
  "jobId": "job-123",
  "academyId": "acad-1",
  "videoPath": "data/soccer.mp4",
  "stride": 3,
  "extractClips": true,
  "assignments": {
    "3": { "playerId": "player-uuid", "jerseyNumber": 10 }
  }
}
```

### API المنصة (منفذ 3000)

| الطريقة | المسار | الوصف |
|---|---|---|
| GET | `/health` | فحص الحياة |
| GET | `/players?academyId=` | قائمة اللاعبين |
| POST | `/players` | إضافة لاعب برقم قميص |
| GET | `/players/{id}` | بيانات لاعب |
| GET | `/players/{id}/analysis` | جلسات اللاعب ولقطاته |
| GET | `/videos` | إعدادات الرفع: المجلد، الحد الأقصى، الصيغ المسموحة |
| POST | `/videos` | رفع ملف فيديو (multipart، الحقل `file`) |
| POST | `/analysis-jobs` | بدء تحليل فيديو |
| GET | `/analysis-jobs?academyId=` | قائمة المهام |
| GET | `/analysis-jobs/{id}` | حالة المهمة |
| GET | `/analysis-jobs/{id}/result` | النتيجة |
| POST | `/analysis-jobs/{id}/tracks/{trackId}/assign` | ربط مسار بلاعب |

---

## 4. التشغيل

### 1) خدمة الرؤية

```bash
cd services/vision
# Windows
.venv\Scripts\python -m uvicorn service:app --reload --port 8000
# Linux/macOS
.venv/bin/python -m uvicorn service:app --reload --port 8000
```

> التحليل الفعلي يحتاج `ultralytics` + `torch` (في `requirements.txt`). بدونهما
> تعمل الخدمة وتُسجّل المهمة، لكنها تفشل عند تشغيل النموذج.

### 2) API

```bash
corepack pnpm dev:api
```

### 3) الويب

```bash
corepack pnpm dev:web
```

افتح <http://localhost:3001>:

1. **اللاعبون** → أضف لاعبًا برقم قميصه.
2. **تحليل جديد** → ارفع ملف فيديو من جهازك، أو أدخل مسارًا محليًا
   (`data/soccer.mp4` نسبةً إلى مجلد `services/vision`).
3. انتظر اكتمال المهمة.
4. عيّن كل مسار (`track_id`) للاعب.
5. افتح **ملف اللاعب** لرؤية المقاييس واللقطات.

> لتشغيل API على Postgres: صدّر `DATABASE_URL` قبل `pnpm dev:api`. عند الإقلاع
> تُنشأ الجداول المطلوبة وتُزرع أكاديمية افتراضية تلقائيًا، ويصبح كل شيء محفوظًا
> بعد إعادة التشغيل. بدون `DATABASE_URL` يعمل كل شيء في الذاكرة كما سبق.

---

## 5. عقد النتيجة

`VisionSessionResult` (camelCase في JSON):

```json
{
  "schemaVersion": "1.0",
  "jobId": "job-123",
  "academyId": "acad-1",
  "source": { "kind": "local", "durationSec": 165.0, "fps": 29.97 },
  "players": [
    {
      "trackId": 3,
      "team": "A",
      "jerseyNumber": 10,
      "playerId": "player-uuid",
      "metrics": {
        "avgSpeedMps": 2.1,
        "maxSpeedMps": 7.9,
        "totalDistanceM": 512.4,
        "sprintCount": 4,
        "passes": 3,
        "shots": 0,
        "possessionPct": 14.3
      },
      "alerts": [
        { "type": "fatigue", "severity": "info", "timestamp": 20.0, "message": "..." }
      ]
    }
  ],
  "events": [],
  "clips": [
    {
      "key": "data/clips/job-123/track-3-kick-14000.mp4",
      "trackId": 3,
      "eventType": "kick",
      "startSec": 9.0,
      "endSec": 19.0,
      "durationSec": 10.0
    }
  ],
  "calibration": { "pixelsPerMeter": 28.4, "method": "player_height" },
  "warnings": []
}
```

اختبار العقد:

```bash
cd services/vision
.venv\Scripts\python -m pytest tests/test_contract.py -q
```

---

## 6. ما هو مكتمل الآن

- [x] عقد `VisionSessionResult` في Python + TypeScript.
- [x] تحويل تقرير الجلسة الحقيقي إلى العقد.
- [x] خدمة FastAPI: `/analyze`, حالة المهمة، النتيجة، JSON Schema.
- [x] قصّ اللقطات حول الأحداث باستخدام OpenCV.
- [x] تقديم اللقطات والصور المصغّرة عبر HTTP.
- [x] API: لاعبون، مهام تحليل، تعيين مسار، ملف لاعب.
- [x] رفع الفيديو من المتصفح عبر `POST /videos` (تخزين محلي، الحقل `file`،
      تحقق من الصيغة والحجم) وإرجاع مسار مطلق تستهلكه خدمة الرؤية.
- [x] حفظ اللاعبين ومهام التحليل في Postgres عند ضبط `DATABASE_URL`
      (`academy`, `player`, `analysis_job`) مع اختبار تكامل على Postgres حقيقي.
- [x] طابور Redis لعامل الرؤية المستقل (`worker.py`) مع سجل مهام مشترك في
      Redis، وبديل داخل العملية عند غياب `REDIS_URL`.
- [x] مصادقة الويب عبر Keycloak (Authorization Code + PKCE) وإرفاق التوكن
      تلقائيًا بطلبات API، مع وضع تطوير بلا دخول عند غياب الإعداد.
- [x] OCR لرقم القميص (RapidOCR) داخل خط الرؤية، مع ربط تلقائي مقترح للمسار
      باللاعب في API عند ثقة كافية.
- [x] شاشة معايرة الملعب في الويب: معاينة الفيديو المحلي والنقر على 4 زوايا
      وإرسال النقاط (homography) مع مهمة التحليل.
- [x] مشغّل ترحيلات بمعاملات + سياسات RLS لعزل الأكاديميات في قاعدة البيانات
      (تُضبط هوية الأكاديمية محليًا في معاملة لكل استعلام).
- [x] إشعارات داخل التطبيق: جرس بعدد غير المقروء، صفحة إشعارات، وتعليم كمقروء،
      مع توليد تلقائي عند إصابة جديدة/عودة للتدريب/اكتمال تحليل.
- [x] إدخال أحمال التدريب (RPE × الدقائق) وحفظها، مع لوحة ACWR/خطر إصابة
      وأسبابها في ملف اللاعب (الحساب في الويب عبر `libs/domain`).
- [x] سجل إصابات كامل (تشخيص، موضع، شدة، تاريخ، عودة متوقعة) مع مراحل RTP
      0–5، تسجيل العودة، وحساب أيام الغياب.
- [x] واجهات ويب عربية RTL.
- [x] migration لـ `analysis_job` و`session_track` وربط `video_clip` باللاعب.
- [x] اختبارات: 123 Python + 2 API + 59 domain.

## 7. القيود الحالية (الخطوة التالية)

| القيد | الأثر | الحل |
|---|---|---|
| بدون `REDIS_URL`: مهام الرؤية في الذاكرة | فقدان مهام العامل عند إعادة التشغيل (API محفوظ في Postgres) | شغّل Redis + `worker.py` |
| تخزين الفيديو محلي على جهاز API | لا مشاركة بين الخوادم ولا روابط مؤقتة | MinIO presigned upload |
| دقة OCR للقميص غير مقيسة | قد يخطئ الرقم على لقطات ضبابية | مجموعة تحقق + تأكيد يدوي (موجود) |
| اللقطات بترميز mp4v | توافق محدود في بعض المتصفحات | ffmpeg → H.264 |
| لا RLS في قاعدة البيانات | العزل مطبَّق على مستوى API فقط | تفعيل RLS على الجداول الحساسة |
| لا حفظ دائم لمعايرة كل ملعب/كاميرا | يعاد إدخال النقاط لكل فيديو | حفظ إعداد الكاميرا في قاعدة البيانات |
| مهمة واحدة لكل عملية | لا تعدد كاميرات | طابور + workers |

---

## 8. اختبار سريع بدون نموذج ML

```bash
cd services/vision
.venv\Scripts\python -m pytest tests/test_service.py tests/test_contract.py tests/test_clips.py -q
```

هذه الاختبارات تغطي: العقد، دورة حياة المهمة، قصّ اللقطات على فيديو حقيقي،
وواجهات HTTP — دون الحاجة إلى YOLO.

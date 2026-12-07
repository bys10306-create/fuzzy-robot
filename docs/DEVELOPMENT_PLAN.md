# خطة تطوير منصة تحليل أكاديميات كرة القدم

> **النطاق:** المشروعان الموجودان في مساحة العمل — `م3` (محرك الرؤية بايثون) و`football-academy-analyzer` (منصة الويب/البيانات).
> **تاريخ التقييم:** 2026-12-07
> **الهدف:** تحويل النموذج الحالي إلى منتج واحد قابل للتشغيل والتجربة في أكاديمية حقيقية.

---

## 1. الملخص التنفيذي

المشروعان ليسا منتجَين منفصلين، بل **نصفان لمنتج واحد**:

- `م3` = **محرك الرؤية والتحليل** — يعمل فعليًا، ومُختبَر، وينتج تقرير جلسة حقيقي من فيديو.
- `football-academy-analyzer` = **منصة البيانات والويب** — العقود، ومنطق المجال، وقاعدة البيانات، والبنية التحتية جاهزة تقريبًا، لكن **التطبيقات نفسها فارغة**.

**الخلاصة:** لا نبدأ بميزات جديدة. الأولوية القصوى هي:

1. **توحيد المشروعين** في مستودع واحد قابل للتشغيل.
2. إكمال **شريحة عمودية واحدة** تعمل من البداية للنهاية: تسجيل دخول → رفع فيديو → تحليل → تقرير محفوظ في قاعدة البيانات.
3. **معالجة دقة الرؤية وهوية اللاعب** مبكرًا، لأنهما أكبر خطر على مصداقية المنتج.
4. بعدها فقط: الكاميرات المباشرة، منع الإصابات، التطوير الفردي، بوابة الأولياء، والذكاء الاصطناعي.

**تقدير زمني واقعي:**

| حجم الفريق | الوصول إلى MVP قابل للتجربة | الوصول إلى منتج تجاري أولي |
|---|---|---|
| مطور واحد + مساعدة جزئية | ~6 أشهر | ~10 أشهر |
| 2 مطورين | ~4 أشهر | ~7 أشهر |
| 3–4 مطورين | ~3 أشهر | ~5 أشهر |

> هذه التقديرات تفترض التركيز على MVP وليس تنفيذ كل بنود `GLOBAL_ROADMAP.md` دفعة واحدة.

---

## 2. جرد ما هو موجود فعليًا

### 2.1 مشروع `م3` — محرك الرؤية (Academy Vision)

| البند | الحالة |
|---|---|
| اللغة/التقنيات | Python 3.12، OpenCV، Ultralytics YOLOv8، FastAPI، Tkinter |
| حجم الكود | 39 ملف Python في `src/` و`tests/`، ~4,000 سطر |
| الاختبارات | **110 اختبارًا: 109 ناجح، 1 فاشل، 1 متجاوز** |
| سبب الفشل | `ModuleNotFoundError: No module named 'cv2'` — الحزمة غير مثبّتة في البيئة الحالية |
| نقاط الدخول | `analyze_video.py` (CLI)، `gui.py` (سطح مكتب)، `src/main.py` (بثّ + API) |
| نموذج مخرجات | `data/report.json` — تقرير جلسة حقيقي لـ 82 ثانية فيديو |

**ما يعمل فعليًا (مُختبَر):**

- التقاط RTSP مع إعادة اتصال تلقائية (`src/capture/rtsp_capture.py`).
- كشف اللاعبين + تقدير الوضعية 17 مفصلًا (`src/vision/detector.py`).
- تتبّع ByteTrack-lite مع تنبؤ الحركة (`src/vision/tracker.py`).
- كشف الكرة وتتبّعها (`src/vision/ball_detector.py`, `ball_tracker.py`).
- تعويض حركة الكاميرا (`src/vision/camera_motion.py`).
- معايرة تلقائية تقريبية من طول اللاعب (`src/analytics/calibration.py`).
- تصنيف الفرق بلون الزيّ (`src/vision/team_classifier.py`).
- مقاييس السرعة/المسافة/السبرنت (`src/analytics/metrics.py`).
- أحداث متقدمة: تمرير، مراوغة، التحام، استعادة، قفز، رأسية، تسديد (`src/analytics/events.py`).
- إنذار إصابات: انحراف الركبة، الحمل الزائد، الإرهاق (`src/injury/risk.py`).
- API صغير: `/health`, `/alerts`, `/session/report` (`src/dashboard/api.py`).
- واجهة Tkinter عربية + CLI عربي.

**ما لا يعمل / غير موجود:**

- لا حفظ في قاعدة بيانات — التقرير في الذاكرة أو JSON فقط.
- لا ربط بين `track_id` واللاعب الحقيقي (لا رقم قميص، لا Re-ID، لا تعيين يدوي).
- لا واجهة ويب، لا مصادقة، لا صلاحيات، لا تعدد أكاديميات.
- لا دمج بين كاميرات متعددة (multi-camera fusion).
- لا معايرة homography للملعب — الدقة تعتمد على طول اللاعب وزاوية الكاميرا.
- لا Dockerfile، لا CI، لا قفل إصدارات (lockfile).
- لا معالجة غير متزامنة/طابور — كل كاميرا في خيط، والبايثون GIL يحدّ التوسع.
- لا مجموعة تحقق (ground truth) لقياس دقة السرعة/المسافة/الأحداث.

### 2.2 مشروع `football-academy-analyzer` — منصة الويب/البيانات

| البند | الحالة |
|---|---|
| اللغة/التقنيات | TypeScript، Nx، pnpm، NestJS (مخطط)، Next.js (مخطط) |
| حجم كود المجال | 22 ملف TS في `libs/`، ~2,500 سطر |
| مكتبات المجال | `acwr`, `stats`, `maturation`, `positions`, `radar`, `comparison`, `idp`, `biobanding`, `cameras`, `camera-gateway` |
| العقود | `libs/contracts` — كيانات، DTOs، RBAC، أحداث، كاميرات، مقاطع |
| قاعدة البيانات | `init-sql/01_schema.sql` — 18+ جدولًا، TimescaleDB hypertables، PostGIS |
| البنية التحتية | `docker-compose.yml` — Postgres/Timescale، Redis، MinIO، Keycloak، Mailhog، Grafana، Prometheus، go2rtc |
| التطبيقات | **`apps/api/src` و`apps/web/src` فارغتان تمامًا (0 ملفات)** |
| README | **تالف: يحتوي محتوى `package.json` بدل التوثيق** |
| Git | **لا يوجد مستودع Git** |
| CI | غير موجود |

**ما هو جاهز على مستوى الكود:**

- منطق ACWR والراحة/الإجهاد وحمل التدريب (`acwr.ts`).
- إحصاءات المباراة وxG المبدئي (`stats.ts`).
- النضج البيولوجي PHV والطول المتوقع (`maturation.ts`).
- رادار اللاعب 4 محاور (`radar.ts`) — مع قيم مؤقتة لمحاور بدنية/ذهنية.
- مقارنة لاعبين (`comparison.ts`).
- خطط تطوير فردية IDP (`idp.ts`).
- Bio-banding (`biobanding.ts`).
- بناء روابط RTSP لكل ماركة كاميرا + اكتشاف الماركة (`cameras.ts`).
- توليد إعداد go2rtc + خطة تقطيع المقاطع + تقدير النطاق الترددي (`camera-gateway.ts`).
- مخطط قاعدة بيانات شامل + بيانات تجريبية.

**ما لا يعمل / غير موجود:**

- لا تطبيق API (NestJS) ولا تطبيق ويب (Next.js).
- لا `pnpm-workspace.yaml` في الجذر — المستودع ليس workspace فعليًا.
- `node_modules` داخل `libs/` تالفة (روابط pnpm مكسورة)، و`pnpm` و`docker` غير مثبّتين على الجهاز.
- `npx` محظور بسبب Execution Policy في PowerShell.
- لا migrations — `init-sql` يعمل فقط عند أول إنشاء للحاوية.
- لا RLS ولا عزل فعلي بين الأكاديميات.
- لا جداول: أولياء الأمور، الحضور، الدفع، التقييمات، IDP، الأهداف، الرادار، الموافقات، ربط ولي الأمر باللاعب.
- لا ربط بين مخرجات محرك الرؤية وقاعدة البيانات.
- `@faa/core-db` مذكور في `tsconfig.base.json` لكنه غير موجود.
- لا اختبارات E2E ولا تكامل.

### 2.3 الفجوة بين المشروعين

```
محرك الرؤية (Python) ──[JSON في ملف/ذاكرة]──✗──> منصة البيانات (TS/DB)
```

لا يوجد عقد بيانات موحّد، ولا طابور مهام، ولا خدمة وسيطة، ولا خريطة `track_id → player_id`.
هذه هي **الفجوة المعمارية الأولى** التي يجب إغلاقها.

---

## 3. التشخيص: نقاط القوة والمخاطر

### 3.1 نقاط القوة

- محرك رؤية حقيقي ومُختبَر، وليس نموذجًا أوليًا فارغًا.
- توثيق عربي جيد داخل الكود (docstrings تشرح القيود بصدق).
- فصل واضح بين الطبقات عبر عقود `Frame → Detection → PlayerTrack → SessionReport`.
- منطق مجال TypeScript نقي وقابل للاختبار.
- مخطط قاعدة بيانات قوي يغطي معظم كيانات الأكاديمية.
- بنية تحتية جاهزة (Keycloak, MinIO, go2rtc, Grafana).
- ميزة فارقة حقيقية: ربط كاميرات CCTV العادية بدل كاميرات Veo/PlaySight الغالية.

### 3.2 الفجوات مرتبة بالأولوية

#### P0 — عوائق تمنع وجود منتج

| # | الفجوة | الأثر | الإصلاح المقترح |
|---|---|---|---|
| 1 | `apps/api` و`apps/web` فارغتان | لا يوجد منتج ويب إطلاقًا | بناء تطبيقين كاملين بالحد الأدنى |
| 2 | المستودع غير قابل للتشغيل | لا يمكن لأي مطور تشغيله | `pnpm-workspace.yaml` + إصلاح `node_modules` + تثبيت pnpm/docker |
| 3 | لا عقد بيانات بين Python وTS | لا يمكن حفظ نتائج التحليل | JSON Schema + Pydantic + أنواع TS مولّدة |
| 4 | لا حفظ/تعيين هوية اللاعب | التقارير بلا أسماء، ولا تاريخ | جداول `analysis_job` و`session_track` + شاشة تعيين |
| 5 | أمان افتراضي غير إنتاجي | خطر تسريب بيانات قُصّر | إزالة كلمات المرور الافتراضية، RBAC، RLS، تشفير أسرار الكاميرات |
| 6 | README تالف + لا Git + لا CI | لا مصدر حقيقة ولا حماية من الانحدار | إصلاح README، `git init`، GitHub Actions |
| 7 | PostGIS قد لا يعمل على صورة Timescale | فشل تهيئة قاعدة البيانات | التحقق من الصورة أو استخدام `timescaledb-ha` أو إزالة PostGIS إن لم يكن لازمًا |
| 8 | `track_id` ≠ لاعب حقيقي | لا قيمة عملية للمدرب | تعيين يدوي أولًا، ثم OCR لرقم القميص |

#### P1 — جودة ومصداقية

| # | الفجوة | الأثر | الإصلاح |
|---|---|---|---|
| 9 | المعايرة تقريبية (طول اللاعب) | سرعة/مسافة غير دقيقة على زوايا مختلفة | homography لأرضية الملعب + شاشة معايرة 4 نقاط |
| 10 | الأحداث المتقدمة heuristics | تمريرات/تسديدات كاذبة | مجموعة تحقق معلّقة + عتبات قابلة للمعايرة + ثقة لكل حدث |
| 11 | `possession._player_center_at` يبحث خطيًا لكل لحظة | بطء O(P×B×N) | فهرسة زمنية + `bisect` + numpy |
| 12 | خيوط لكل كاميرا مع GIL | لا توسع أفقي | عمليات/خدمات منفصلة + طابور + إسقاط إطارات |
| 13 | `acwrRiskZone` يسمّي منطقة الأمان "moderate" | تفسير خطر مضلّل | إعادة تسمية المناطق وتوثيقها |
| 14 | `computeMonotony` يستبعد أيام الراحة | حساب رتابة غير قياسي | تضمين الأصفار أو توثيق القرار |
| 15 | رادار: محاور بدنية/ذهنية قيم ثابتة | تقييم غير حقيقي | ربطها باختبارات لياقة وتقييمات |
| 16 | `camera-gateway` يفترض منفذ ONVIF = RTSP+7446 | فشل اكتشاف بعض الكاميرات | حقل منفذ ONVIF صريح |
| 17 | `buildClipPlan` يستخدم `plans.length` كـ eventIndex | ربط خاطئ بالأحداث | استخدام ترتيب الحدث الأصلي |
| 18 | لا migrations | تحديث المخطط يكسر البيانات | أداة migrations (Drizzle/Prisma/node-pg-migrate) |
| 19 | Keycloak في نفس قاعدة بيانات التطبيق | خلط جداول وأمان | قاعدة/مخطط منفصل لـ Keycloak |
| 20 | لا مراقبة فعلية | لا نعرف الأعطال | OpenTelemetry + مقاييس Prometheus + Sentry |

#### P2 — نمو وتوسع

- بوابة أولياء الأمور + بطاقة تقرير أسبوعية.
- الحضور والجدولة والدفع.
- IDP بأهداف SMART + تقييم ذاتي.
- مساعد AI عربي.
- تقييم سوقي واحتمالية الوصول للفريق الأول.
- شبكة أكاديميات ومعايرة بينها.
- تطبيق PWA أوفلاين-أولًا.
- تعدد الكاميرات وRe-ID عبر الكاميرات.

---

## 4. القرار المعماري المقترح

### 4.1 التوحيد وليس الازدواج

**التوصية:** `football-academy-analyzer` هو المستودع الأم (المنصة)، و`م3` يصبح **خدمة الرؤية** داخله.

```
football-academy-analyzer/
├── apps/
│   ├── api/                 NestJS — REST + WebSocket/SSE + RBAC
│   └── web/                 Next.js — RTL عربي/إنجليزي
├── libs/
│   ├── contracts/           أنواع + JSON Schema + DTOs
│   ├── domain/              منطق نقي (ACWR, radar, IDP, maturation)
│   └── core-db/             مخطط + migrations + repositories
├── services/
│   ├── vision/              Python — محرك م٣ الحالي + FastAPI + worker
│   └── ai/                  FastAPI — مساعد عربي (لاحقًا)
├── infra/
│   ├── docker/              Dockerfiles
│   ├── grafana/             لوحات
│   └── prometheus/
├── docs/
└── pnpm-workspace.yaml
```

**لماذا لا نعيد كتابة محرك الرؤية؟** لأنه يعمل ومُختبَر، وإعادة كتابته بـ TypeScript أو من الصفر تهدر أشهرًا. نغلّفه فقط بعقد واضح وواجهة خدمة.

### 4.2 تقسيم المسؤوليات (مهم لمنع الازدواج)

| الطبقة | المسؤولية | مصدر الحقيقة |
|---|---|---|
| `services/vision` (Python) | استخراج الأحداث والمقاييس من الفيديو: سرعة، مسافة، تمرير، تسديد، إنذارات حركية | **مصدر الحقيقة** للبيانات المشتقة من الفيديو |
| `libs/domain` (TS) | حسابات طولية: ACWR، رتابة، إجهاد، رادار، IDP، نضج، مقارنة | **مصدر الحقيقة** للتحليلات الطولية |
| `apps/api` | التحقق، الصلاحيات، العزل بين الأكاديميات، الحفظ، التصدير | **مصدر الحقيقة** للوصول والبيانات |
| `apps/web` | العرض والتفاعل | لا منطق أعمال |

**قاعدة ذهبية:** لا نعيد حساب ACWR في Python، ولا نعيد حساب سرعة اللاعب في TS. كل رقم له مالك واحد.

### 4.3 عقد البيانات بين الرؤية والمنصة

نعرّف عقدًا واحدًا `VisionSessionResult` (JSON Schema) يلتزم به الطرفان:

```json
{
  "jobId": "uuid",
  "academyId": "uuid",
  "cameraId": "uuid|null",
  "source": { "kind": "upload|live", "url": "...", "durationSec": 82.7, "fps": 30 },
  "startedAt": "ISO-8601",
  "endedAt": "ISO-8601",
  "players": [
    {
      "trackId": 3,
      "team": "A|B|null",
      "jerseyNumber": 10,
      "confidence": 0.82,
      "metrics": {
        "avgSpeedMps": 3.2, "maxSpeedMps": 7.9,
        "totalDistanceM": 512.4, "sprintCount": 4,
        "possessionPct": 14.3, "passes": 3, "dribbles": 1,
        "challengesWon": 0, "recoveries": 3, "jumps": 0,
        "headers": 0, "shots": 0, "maxShotSpeedMps": 0
      },
      "alerts": [
        { "type": "knee_valgus", "severity": "warning", "timestamp": 12.4, "message": "..." }
      ]
    }
  ],
  "events": [
    { "trackId": 3, "type": "pass", "timestamp": 14.2, "x": 0.42, "y": 0.61, "outcome": "complete", "confidence": 0.6 }
  ],
  "calibration": { "pixelsPerMeter": 28.4, "method": "player_height|homography" },
  "warnings": ["..."],
  "modelVersions": { "detector": "yolov8n.pt", "pose": "yolov8n-pose.pt" }
}
```

**التنفيذ:**
- Pydantic model في `services/vision` يولّد JSON Schema.
- أنواع TS في `libs/contracts` تُولّد من نفس الـSchema (أو العكس) لمنع الانحراف.
- اختبار عقد (contract test) يفشل إذا تغيّر الشكل دون تحديث الطرفين.

### 4.4 تدفّق العمل المقترح

**رفع فيديو (MVP):**

```
Web → API: POST /videos/presign
Web → MinIO: PUT الفيديو مباشرة
Web → API: POST /analysis-jobs { videoKey, matchId?, sessionId? }
API → Redis/BullMQ: job
Vision Worker: يسحب الفيديو → Pipeline → النتيجة
Worker → API: POST /internal/analysis-jobs/:id/result (service token)
API → Postgres: يحفظ session + events + report
Web: يتابع الحالة (SSE/WebSocket) → يعرض التقرير
```

**بثّ مباشر (المرحلة 2):**

```
go2rtc ← كاميرات RTSP/ONVIF
Vision Worker ← RTSP مباشرة
Worker → Redis Pub/Sub: تنبيهات لحظية
API → SSE/WebSocket → Web
```

**قرار مهم:** لا نستخدم HTTP متزامنًا للفيديوهات الطويلة. الطابور ضروري للتوسع وإعادة المحاولة.

---

## 5. خطة التنفيذ (Roadmap عملي)

### المرحلة 0 — تثبيت الأساس وتوحيد المستودع (أسبوع واحد)

**الهدف:** أي مطور يستطيع تشغيل كل شيء بأمر واحد، والاختبارات خضراء.

- [x] إصلاح `football-academy-analyzer/README.md` (استعادة التوثيق).
- [x] `git init` + `.gitattributes` + إزالة `dist/` و`tsbuildinfo` و`node_modules` من التتبّع.
- [x] إضافة `pnpm-workspace.yaml` و`apps/*/project.json` و`libs/*/project.json`.
- [x] تثبيت pnpm عبر `corepack enable` ثم `pnpm install` من الجذر.
- [x] حذف `node_modules` التالفة وإعادة التثبيت النظيف.
- [x] إضافة Dockerfiles: `apps/api`, `apps/web`, `services/vision`.
- [x] إضافة `docker compose` تطويري يشغّل API + Web + Postgres + Redis + MinIO.
- [x] إنشاء `.venv` بايثون + `requirements-test.lock` + تثبيت `opencv-python` وإصلاح الاختبار الفاشل.
- [x] إضافة GitHub Actions: `pytest`, `vitest`, `tsc`, `lint`, بناء Docker.
- [x] إضافة `Makefile` بأوامر: `dev`, `test`, `lint`, `up`, `down`.
- [x] توثيق `docs/SETUP.md` بمتطلبات Windows/Linux.

**حالة التنفيذ (2026-12-07):** مكتملة. النتائج المتحققة:

- JS/TS: 59 اختبار مجال ناجح، وفحص أنواع وبناء API/Web ناجح.
- Python: **113 اختبارًا ناجحًا**، و`ruff` نظيف.
- API: `/health` يعيد 200، وWeb: الصفحة الرئيسية RTL و`/api/health` يعيد 200.
- Git: مستودع `main` مع أول commit.
- متبقٍّ للتحقق لاحقًا: `docker compose up` (Docker غير مثبّت على جهاز التطوير الحالي).

**معيار القبول:**
- `pnpm test` و`pytest` يمرّان بالكامل.
- `docker compose up` يرفع كل الخدمات بحالة healthy.
- `pnpm dev` يشغّل API وWeb.
- CI أخضر على أول PR.

### المرحلة 1 — الشريحة العمودية MVP (3–4 أسابيع)

**الهدف:** تجربة كاملة من تسجيل الدخول إلى تقرير محفوظ.

**API (NestJS):**
- [ ] وحدة `auth` — التحقق من JWT الصادر من Keycloak + حراسات الصلاحيات من `ROLE_PERMISSIONS`.
- [ ] وحدة `academies` — قراءة/تحديث إعدادات الأكاديمية.
- [ ] وحدة `players` — CRUD + بحث + ترقيم صفحات + فلترة (عمر/مركز/فريق).
- [ ] وحدة `teams` و`seasons`.
- [ ] وحدة `videos` — presigned upload إلى MinIO.
- [ ] وحدة `analysis-jobs` — إنشاء، حالة، إلغاء، نتيجة.
- [ ] وحدة `reports` — تقرير جلسة، تصدير PDF/CSV.
- [ ] وحدة `internal` — استقبال نتيجة العامل بتوكن خدمة.
- [ ] عزل كل الاستعلامات بـ`academy_id` من التوكن.
- [ ] توثيق OpenAPI تلقائي.

**قاعدة البيانات:**
- [ ] إضافة `analysis_job` (id, academy_id, video_key, status, progress, error, result_jsonb, created_at, finished_at).
- [ ] إضافة `session_track` (session_id, track_id, player_id, confidence, assigned_by, assigned_at).
- [ ] إضافة `parent` و`player_parent` (استعدادًا للمرحلة 4).
- [ ] إضافة `consent` (موافقة ولي الأمر على التصوير والمعالجة).
- [ ] إضافة `schema_migrations` وأداة migrations.
- [ ] تفعيل RLS على الجداول الحساسة (اختياري في MVP، إلزامي قبل التجربة).

**خدمة الرؤية:**
- [ ] نقل كود `م3` إلى `services/vision` مع الحفاظ على الاختبارات.
- [ ] إضافة FastAPI: `/health`, `/analyze` (job payload), `/version`.
- [ ] إضافة عامل BullMQ أو RQ يستهلك المهام.
- [ ] إضافة Dockerfile + دعم CPU أولًا وGPU اختياريًا.
- [ ] تحويل `SessionReport` إلى `VisionSessionResult` والتحقق من العقد.
- [ ] إضافة تتبّع التقدّم (progress) وإرساله للـAPI.

**الويب (Next.js):**
- [ ] هيكل RTL كامل + خط عربي + `next-intl` (عربي/إنجليزي).
- [ ] شاشة تسجيل الدخول عبر Keycloak.
- [ ] تخطيط التطبيق: شريط جانبي (لوحة القيادة، اللاعبون، التحليل، التقارير، الإعدادات).
- [ ] صفحة اللاعبين: قائمة، بحث، إضافة/تعديل.
- [ ] صفحة "تحليل جديد": رفع فيديو + اختيار فريق/مباراة + بدء.
- [ ] صفحة حالة المهمة: تقدّم + سجل + إعادة محاولة.
- [ ] صفحة التقرير: جدول لاعبين، مقاييس، تنبيهات، تصدير.
- [ ] شاشة تعيين المسارات: لكل `track_id` صورة مصغّرة + اختيار لاعب من القائمة.
- [ ] مكونات: بطاقة لاعب، رادار، رسم منحنى، جدول قابل للفرز.

**معيار القبول (MVP):**
1. مدرب يسجّل الدخول بدور `coach`.
2. يرفع فيديو مدته 2–5 دقائق.
3. تظهر حالة المهمة ثم تكتمل.
4. يرى تقريرًا لكل مسار، ويعيّن المسارات لأسماء لاعبين.
5. يُحفظ التقرير ويظهر في تاريخ اللاعب.
6. يصدّر PDF/CSV.
7. كل البيانات معزولة حسب الأكاديمية.
8. اختبار E2E واحد يغطي المسار كاملًا في CI.

### المرحلة 2 — دقة الرؤية والكاميرات المباشرة (4–5 أسابيع)

**الدقة:**
- [ ] شاشة معايرة homography: اختيار 4 نقاط على أرضية الملعب → تحويل بكسل↔متر.
- [ ] استخدام المعايرة في السرعة/المسافة بدل تقدير طول اللاعب.
- [ ] استبدال/تقوية المتتبّع (ByteTrack/BoT-SORT عبر `supervision` أو تحسين الحالي).
- [ ] OCR لرقم القميص (EasyOCR/TrOCR) + تعيين تلقائي مبدئي.
- [ ] بناء مجموعة تحقق: 5–10 مقاطع معلّقة يدويًا (سرعة، مسافة، تمريرات، تسديدات).
- [ ] قياس MAE للسرعة والمسافة، وPrecision/Recall للأحداث، وتوثيق النتائج.
- [ ] إضافة "ثقة" لكل حدث، وإخفاء الأحداث منخفضة الثقة أو تعليمها.
- [ ] تحسين أداء `possession` بفهرسة زمنية.
- [ ] إسقاط الإطارات عند تراكم التأخير في البثّ المباشر.

**الكاميرات:**
- [ ] CRUD لسجلّ الكاميرات في الويب.
- [ ] اكتشاف الماركة من RTSP + توليد `camera-config.yml`.
- [ ] بثّ مباشر WebRTC/HLS عبر go2rtc.
- [ ] لقطة فورية + تسجيل مخزّن في المتصفح.
- [ ] تنبيهات لحظية عبر SSE/WebSocket.
- [ ] تقطيع تلقائي للمقاطع من الأحداث + حفظ في MinIO + `video_clip`.

**معيار القبول:**
- خطأ السرعة ≤ 10% أو ≤ 1.5 km/h على مجموعة التحقق.
- خطأ المسافة ≤ 10%.
- زمن وصول البثّ < 2 ثانية.
- مقطع هدف/تسديدة يُنتج خلال 30 ثانية من الحدث.

### المرحلة 3 — منع الإصابات والتطوير الفردي (3–4 أسابيع)

- [ ] إدخال أحمال التدريب: RPE × المدة، GPS CSV، أو إدخال يدوي.
- [ ] حساب ACWR، الرتابة، الإجهاد أسبوعيًا في API.
- [ ] لوحة "خطر الإصابة" لكل لاعب مع الأسباب.
- [ ] سجل الإصابات + أيام الغياب + التكرار.
- [ ] بروتوكول العودة للتدريب (RTP) تدريجي.
- [ ] تتبع النمو (طول/وزن/جلوس) + منحنى PHV + توصية bio-band.
- [ ] بطارية اختبارات لياقة (Yo-Yo، 30م، CMJ) مع معايير عمرية.
- [ ] رادار اللاعب + مقارنة لاعبين + IDP بأهداف SMART.
- [ ] تقييم ذاتي للاعب بعد المباراة/الحصة.
- [ ] ربط كل ذلك بتقرير أسبوعي.

**معيار القبول:**
- تقرير أسبوعي بأسماء اللاعبين المعرضين للخطر وأسبابه.
- رادار وIDP يُحدَّثان تلقائيًا من البيانات.

### المرحلة 4 — أولياء الأمور والتقارير والذكاء الاصطناعي (3–4 أسابيع)

- [ ] بوابة ولي الأمر: تقرير أسبوعي مبسّط بلا ملاحظات خام.
- [ ] ربط ولي الأمر باللاعب + صلاحيات قراءة فقط.
- [ ] إنذار retention (تراجع الحضور/المغادرة).
- [ ] الحضور والجدولة (أساسي).
- [ ] مساعد AI عربي: تلخيص، إجابة أسئلة، توصيات من البيانات.
- [ ] توليد تقرير تقييم تلقائي من ملاحظات المدرب.
- [ ] تقييم سوقي مبدئي + احتمالية الفريق الأول (نموذج بسيط قابل للتفسير).
- [ ] معايرة بين الأكاديميات (لاحقًا).

**معيار القبول:**
- ولي أمر يرى تقرير ابنه الأسبوعي ويقارن تطوره.
- سؤال "من أفضل مهاجم واعد؟" يعطي إجابة + بيانات + فيديو.

### المرحلة 5 — التصليب والتجربة الميدانية (3 أسابيع)

- [ ] مراجعة أمان (Keycloak production، TLS، أسرار، RLS، rate limiting).
- [ ] نسخ احتياطي واستعادة مجرّبة.
- [ ] مراقبة: OTel + Prometheus + Grafana + Sentry.
- [ ] اختبار حمل (عدد كاميرات/فيديوهات متزامنة).
- [ ] توثيق تشغيلي + دليل مدرب + دليل مطور.
- [ ] تجربة مع 2–3 أكاديميات + جمع ملاحظات + قياس نجاح.
- [ ] إصلاح أعلى 10 مشاكل من التجربة.

**معيار القبول:**
- 3 أكاديميات تستخدم النظام أسبوعيًا.
- تقرير نجاح يحدد الاحتفاظ والاستخدام والدقة.

---

## 6. Sprint 0 — أول أسبوعين (مهام جاهزة للتنفيذ)

### الأسبوع 1 — إصلاح الأساس

| اليوم | المهمة | الملفات/الأوامر |
|---|---|---|
| 1 | إصلاح README + git init + .gitattributes | `football-academy-analyzer/README.md` |
| 1 | إزالة `dist`, `tsbuildinfo`, `node_modules` من التتبّع | `.gitignore` |
| 2 | إضافة `pnpm-workspace.yaml` وربط `apps`/`libs` | الجذر |
| 2 | `corepack enable && pnpm install` | الجذر |
| 3 | إنشاء `apps/api` NestJS + `/health` | `apps/api` |
| 3 | إنشاء `apps/web` Next.js + RTL shell | `apps/web` |
| 4 | إضافة Dockerfiles + compose تطويري | `infra/docker` |
| 4 | إصلاح بيئة بايثون + تثبيت opencv + إصلاح الاختبار | `services/vision` |
| 5 | CI: pytest + vitest + tsc + lint + docker build | `.github/workflows` |

### الأسبوع 2 — العقد والشريحة الأولى

| اليوم | المهمة | الملفات |
|---|---|---|
| 6 | تعريف `VisionSessionResult` + Pydantic + TS types | `services/vision`, `libs/contracts` |
| 7 | إضافة `analysis_job` + `session_track` migrations | `libs/core-db` |
| 8 | API: auth guard + players CRUD + upload presign | `apps/api` |
| 9 | Worker: استقبال مهمة + تشغيل pipeline + إرسال النتيجة | `services/vision` |
| 10 | Web: login + players + upload + job status | `apps/web` |
| 10 | Web: report page + manual track assignment | `apps/web` |
| 11 | E2E: login → upload → report | `e2e/` |
| 12 | توثيق + مراجعة + demo | `docs/` |

**مخرج Sprint 0:** فيديو واحد يعبر من الويب إلى Python ويعود بتقرير محفوظ ومعروض بالعربية.

---

## 7. إضافات قاعدة البيانات المطلوبة (مختصر)

```sql
-- مهام التحليل
CREATE TABLE analysis_job (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
  match_id UUID REFERENCES match(id) ON DELETE SET NULL,
  training_session_id UUID REFERENCES training_session(id) ON DELETE SET NULL,
  video_key TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued', -- queued|running|done|failed|cancelled
  progress SMALLINT NOT NULL DEFAULT 0,
  error TEXT,
  result_jsonb JSONB,
  created_by UUID REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

-- ربط المسار باللاعب
CREATE TABLE session_track (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_job_id UUID NOT NULL REFERENCES analysis_job(id) ON DELETE CASCADE,
  track_id INTEGER NOT NULL,
  player_id UUID REFERENCES player(id) ON DELETE SET NULL,
  confidence NUMERIC(4,3),
  assigned_by UUID REFERENCES staff(id),
  assigned_at TIMESTAMPTZ,
  UNIQUE (analysis_job_id, track_id)
);

-- أولياء الأمور والموافقات
CREATE TABLE parent (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
  keycloak_id VARCHAR(120),
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  phone VARCHAR(30),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE player_parent (
  player_id UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  parent_id UUID NOT NULL REFERENCES parent(id) ON DELETE CASCADE,
  relation VARCHAR(30) NOT NULL DEFAULT 'guardian',
  PRIMARY KEY (player_id, parent_id)
);

CREATE TABLE consent (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES parent(id),
  kind VARCHAR(50) NOT NULL, -- video|medical|data_processing
  granted BOOLEAN NOT NULL DEFAULT FALSE,
  granted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  document_url TEXT
);
```

> ملاحظة: الجداول أعلاه إضافية لما هو موجود في `init-sql/01_schema.sql`. لا نعيد كتابة المخطط، بل نضيف migrations فوقه.

---

## 8. خطة الجودة والاختبار

### Python
- `pytest` + `pytest-cov` (هدف ≥ 80% للوحدات الحرجة).
- `ruff` للـlint و`mypy` للأنواع.
- اختبارات انحدار على مقاطع فيديو ثابتة (golden clips) — نتائج متوقعة بسماحية.
- اختبارات عقد: مخرجات Pydantic تطابق JSON Schema.
- اختبار أداء: زمن معالجة دقيقة فيديو على CPU مرجعي.

### TypeScript
- `vitest` للوحدات + `eslint` + `tsc --noEmit`.
- اختبارات تكامل API مع قاعدة بيانات حقيقية (Testcontainers أو compose).
- Playwright E2E للمسار الأساسي.
- اختبارات عقد بين TS وPython.

### CI
- GitHub Actions: مصفوفة (Python + Node)، cache، Docker build، E2E.
- منع الدمج إذا فشل أي فحص.
- تقرير تغطية على PR.

### المراقبة
- OpenTelemetry traces من API والعامل.
- مقاييس: عدد المهام، زمن المعالجة، معدل الفشل، زمن الاستجابة.
- Grafana dashboard جاهز.
- Sentry للأخطاء.

---

## 9. الأمان والخصوصية (غير قابل للتأجيل)

المنتج يتعامل مع **فيديوهات وقُصّر**، لذا:

- [ ] إزالة كل كلمات المرور الافتراضية من `docker-compose.yml` وKeycloak.
- [ ] Keycloak في وضع production + TLS + قاعدة بيانات منفصلة.
- [ ] RBAC فعلي في API (وليس في الواجهة فقط).
- [ ] عزل الأكاديميات: `academy_id` في كل استعلام + RLS.
- [ ] تشفير كلمات مرور الكاميرات (libsodium/KMS) — لا تُخزَّن نصًا صريحًا ولا تُرسَل للمتصفح.
- [ ] روابط MinIO موقّعة ومؤقتة.
- [ ] سجل تدقيق (`audit_log`) يُكتب فعليًا عند القراءة/التصدير/التعديل.
- [ ] موافقة ولي الأمر + سياسة احتفاظ + حذف عند الطلب.
- [ ] عدم استخدام التعرّف على الوجه افتراضيًا (مخاطرة قانونية عالية).
- [ ] تقييم أثر حماية البيانات (DPIA) قبل التجربة.
- [ ] نسخ احتياطي مشفّر + اختبار استعادة.

---

## 10. المخاطر وخطط التخفيف

| المخاطرة | الاحتمال | الأثر | التخفيف |
|---|---|---|---|
| دقة الرؤية أقل من توقعات المدرب | عالٍ | عالٍ | معايرة homography + مجموعة تحقق + عرض الثقة + تصحيح يدوي |
| `track_id` يتبدّل أو يختلط | عالٍ | عالٍ | تعيين يدوي أولًا + OCR + متتبّع أقوى + Re-ID |
| توسّع النطاق (Scope creep) | عالٍ | متوسط | MVP محدد + بوابات مراحل + رفض الميزات غير الضرورية |
| ازدواج المنطق بين Python وTS | متوسط | متوسط | عقد واحد + مالك واحد لكل رقم + contract tests |
| نقص GPU/عتاد | متوسط | متوسط | CPU-first + معالجة غير متزامنة + إمكانية edge |
| مسؤولية قانونية (قُصّر/فيديو) | متوسط | عالٍ | موافقات + تشفير + احتفاظ محدود + DPIA |
| اعتماد على مطور واحد | متوسط | عالٍ | توثيق + CI + اختبارات + مراجعة |
| فشل التكامل مع كاميرات ماركات مختلفة | متوسط | متوسط | ONVIF صريح + RTSP override + اختبار لكل ماركة |

---

## 11. ما لا نفعله الآن (لتجنّب التشتت)

- ❌ لا نبدأ بمساعد AI أو تقييم سوقي قبل وجود بيانات تاريخية.
- ❌ لا نبني تطبيق موبايل/PWA قبل اكتمال الويب.
- ❌ لا ننفّذ كل ميزات المنافسين الـ19 دفعة واحدة.
- ❌ لا نعيد كتابة محرك الرؤية من الصفر.
- ❌ لا نضيف دفع/اشتراكات قبل إثبات قيمة التحليل.
- ❌ لا نعتمد على التعرّف على الوجه في MVP.
- ❌ لا نستخدم ClickHouse أو تعقيد بنيوي قبل الحاجة الفعلية.

---

## 12. القرارات المطلوبة منك

قبل بدء التنفيذ، أحتاج حسم هذه النقاط:

1. **المسار:** هل نطوّر المنصة الكاملة (API + Web + Vision) أم نبدأ بأداة Python فقط كمنتج سريع؟
   - التوصية: المنصة الكاملة، لأن أداة Python وحدها لا تحفظ تاريخًا ولا تخدم مدربًا عن بُعد.
2. **المستودع:** هل ننقل `م3` إلى `services/vision` داخل `football-academy-analyzer` (توصية) أم نبقيه منفصلًا ونربطه عبر API؟
3. **قاعدة البيانات:** Prisma أم Drizzle أم SQL خام + `node-pg-migrate`؟
   - التوصية: Drizzle أو SQL خام + migrations، لأن Timescale يحتاج SQL مخصصًا.
4. **الواجهة:** Next.js + Tailwind + shadcn/ui (توصية) أم بديل؟
5. **النشر:** Docker Compose على سيرفر واحد (توصية للبداية) أم Kubernetes؟
6. **الأولوية الأولى:** هل نبدأ بـ (أ) رفع فيديو وتحليل، أم (ب) الكاميرات المباشرة، أم (ج) منع الإصابات؟
   - التوصية: (أ) لأنها تثبت القيمة وتنتج بيانات.
7. **الفريق/الوقت:** كم مطورًا وكم ساعة أسبوعيًا؟ لأضبط الجدول بدقة.

---

## 13. المراجع داخل المشروع

- `م3/README.md` — نظرة عامة على محرك الرؤية.
- `م3/src/common/types.py` — عقود الطبقات.
- `م3/src/pipeline.py` — خط الأنابيب.
- `م3/src/analytics/events.py` — الأحداث المتقدمة وقيودها.
- `م3/src/injury/risk.py` — إنذارات الإصابات.
- `football-academy-analyzer/GLOBAL_ROADMAP.md` — الرؤية طويلة المدى.
- `football-academy-analyzer/init-sql/01_schema.sql` — مخطط قاعدة البيانات.
- `football-academy-analyzer/libs/domain/` — منطق المجال.
- `football-academy-analyzer/docs/CAMERAS.md` — تكامل الكاميرات.
- `football-academy-analyzer/docker-compose.yml` — البنية التحتية.

---

**الخطوة التالية المقترحة:** تنفيذ Sprint 0 (أسبوع واحد) للوصول إلى مستودع نظيف قابل للتشغيل، ثم بدء الشريحة العمودية MVP.

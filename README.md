# Football Academy Analyzer

منصة عربية أولًا لتحليل أداء لاعبي أكاديميات كرة القدم، ومنع الإصابات، ومتابعة
التطوير الفردي — مبنية على كاميرات المراقبة العادية (CCTV) بدلًا من الكاميرات
الاحترافية المكلفة.

> **الحالة الحالية: المرحلة 0 — الأساس.** المستودع قابل للتشغيل، والاختبارات
> والبناء يمرّان، وتطبيقا API وWeb يعملان بالحد الأدنى. تحليل الفيديو الفعلي
> يُدمج في المرحلة 1. راجع [`docs/DEVELOPMENT_PLAN.md`](docs/DEVELOPMENT_PLAN.md).

---

## المحتويات

| المسار | الوصف |
|---|---|
| `apps/api` | واجهة REST (NestJS) — المصادقة، اللاعبون، مهام التحليل، التقارير |
| `apps/web` | واجهة الويب (Next.js) — عربية RTL |
| `libs/contracts` | العقود والأنواع المشتركة بين الواجهة والخدمات |
| `libs/domain` | منطق المجال النقي: ACWR، الرادار، النضج، IDP، الكاميرات |
| `libs/core-db` | مخطط قاعدة البيانات والـ migrations (المرحلة 1) |
| `services/vision` | محرك الرؤية (Python + YOLOv8 + OpenCV) |
| `init-sql` | مخطط Postgres/TimescaleDB والبيانات الأولية |
| `keycloak/realms` | تعريف Realm والمستخدمين والصلاحيات |
| `docs` | خطة التطوير وتوثيق الكاميرات والتشغيل |

---

## المتطلبات

- **Node.js** ≥ 20.9 (مُختبَر على 24.x)
- **pnpm** ≥ 9 (عبر Corepack: `corepack enable`)
- **Python** 3.12
- **Docker Desktop** (لتشغيل Postgres/Redis/MinIO/Keycloak)

> على Windows: إذا ظهر خطأ `running scripts is disabled`، استخدم
> `corepack pnpm ...` بدلًا من `pnpm` مباشرة، أو فعّل تنفيذ السكربتات للمستخدم
> الحالي عبر `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

---

## التشغيل السريع

```bash
# 1) إعداد متغيّرات البيئة
cp .env.example .env          # PowerShell: Copy-Item .env.example .env

# 2) تثبيت اعتماديات JavaScript
corepack enable
pnpm install

# 3) تشغيل البنية التحتية (Postgres, Redis, MinIO, Keycloak, ...)
pnpm infra:up

# 4) تشغيل API وWeb
pnpm dev
```

- API: <http://localhost:3000/health>
- Web: <http://localhost:3001>
- Keycloak: <http://localhost:8080>
- MinIO Console: <http://localhost:9001>
- Grafana: <http://localhost:3002>
- Camera hub (go2rtc): <http://localhost:1984>

### تشغيل كل شيء في Docker

```bash
pnpm apps:up      # يبني ويشغّل api + web + vision فوق البنية التحتية
pnpm apps:down
```

---

## خدمة الرؤية (Python)

```bash
cd services/vision

# بيئة اختبار خفيفة (بدون torch/ultralytics)
python -m venv .venv
# Windows:
.venv\Scripts\python -m pip install -r requirements-test.txt
# Linux/macOS:
# .venv/bin/python -m pip install -r requirements-test.txt

pytest -q
python -m uvicorn service:app --reload --port 8000
```

- الصحة: <http://localhost:8000/health>
- الإصدار: <http://localhost:8000/version>

الاعتماديات الكاملة (YOLOv8/Ultralytics) موجودة في `requirements.txt` وتُثبَّت في
المرحلة 1 عند تشغيل عامل التحليل.

---

## الأوامر

| الأمر | الوظيفة |
|---|---|
| `pnpm dev` | تشغيل API وWeb معًا |
| `pnpm build` | بناء كل المشاريع |
| `pnpm test` | اختبارات JavaScript/TypeScript |
| `pnpm lint` | فحص الأنواع |
| `pnpm vision:test` | اختبارات Python |
| `pnpm infra:up` / `infra:down` | تشغيل/إيقاف البنية التحتية |
| `pnpm apps:up` / `apps:down` | تشغيل/إيقاف التطبيقات في Docker |
| `pnpm format` | تنسيق الملفات بـ Prettier |

على Windows يمكن استخدام `Makefile` عبر `make` إن توفّر، وإلا فالأوامر أعلاه
تعمل مباشرة.

---

## البنية

```
football-academy-analyzer/
├── apps/
│   ├── api/                 NestJS REST API
│   └── web/                 Next.js (RTL)
├── libs/
│   ├── contracts/           أنواع وعقود مشتركة
│   ├── domain/              منطق تحليلي نقي + اختبارات
│   └── core-db/             قاعدة البيانات وmigrations
├── services/
│   └── vision/              محرك الرؤية Python
├── init-sql/                مخطط Postgres/Timescale
├── keycloak/realms/         Realm جاهز للاستيراد
├── docs/                    التوثيق
└── docker-compose.yml       البنية التحتية
```

---

## مبادئ التطوير

1. **مصدر حقيقة واحد لكل رقم:** بيانات الفيديو من Python، التحليلات الطولية من
   TypeScript. لا نعيد حساب الشيء نفسه في الطرفين.
2. **عقد بيانات موحّد** بين محرك الرؤية والمنصة (`VisionSessionResult`).
3. **عزل الأكاديميات** إلزامي في كل استعلام.
4. **لا أسرار في المستودع:** `.env` مستثنى، وكلمات المرور الافتراضية للتطوير فقط.
5. **كل تغيير يمر عبر CI:** اختبارات + فحص أنواع + بناء.

---

## التوثيق

- [`docs/DEVELOPMENT_PLAN.md`](docs/DEVELOPMENT_PLAN.md) — الخطة الكاملة والمراحل.
- [`docs/SETUP.md`](docs/SETUP.md) — إعداد بيئة التطوير خطوة بخطوة.
- [`docs/CAMERAS.md`](docs/CAMERAS.md) — تكامل كاميرات CCTV عبر go2rtc.
- [`GLOBAL_ROADMAP.md`](GLOBAL_ROADMAP.md) — الرؤية طويلة المدى وتحليل المنافسين.

---

## الترخيص

خاص وغير مرخّص للاستخدام العام (UNLICENSED).

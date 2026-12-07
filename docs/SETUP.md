# دليل إعداد بيئة التطوير

هذا الدليل يشرح تجهيز المشروع من الصفر على **Windows** أو **Linux/macOS**،
وحلّ المشكلات الشائعة التي واجهناها فعليًا في هذا المستودع.

---

## 1. المتطلبات

| الأداة | الإصدار الأدنى | التحقق |
|---|---|---|
| Node.js | 20.9 (مُختبَر 24.x) | `node --version` |
| Corepack | مرفق مع Node | `corepack --version` |
| pnpm | 9 (مثبّت في `package.json`) | `corepack pnpm --version` |
| Python | 3.12 | `python --version` |
| Docker Desktop | حديث | `docker --version` |
| Git | 2.40+ | `git --version` |

> **لا تحتاج** لتثبيت pnpm عالميًا. المشروع يثبّت الإصدار الصحيح تلقائيًا عبر
> Corepack عند أول أمر.

---

## 2. إعداد سريع (Linux/macOS)

```bash
git clone <repo-url> football-academy-analyzer
cd football-academy-analyzer

cp .env.example .env
corepack enable
pnpm install

pnpm infra:up     # Postgres, Redis, MinIO, Keycloak, Mailhog, Grafana
pnpm dev          # API على 3000 وWeb على 3001
```

## 3. إعداد سريع (Windows / PowerShell)

```powershell
git clone <repo-url> football-academy-analyzer
Set-Location football-academy-analyzer

Copy-Item .env.example .env
corepack enable
corepack pnpm install

corepack pnpm infra:up
corepack pnpm dev
```

### مشكلة شائعة: `running scripts is disabled on this system`

PowerShell يمنع تشغيل `npm.ps1` و`pnpm.ps1`. لديك خياران:

```powershell
# الخيار 1 (مفضّل): استخدم corepack مباشرة
corepack pnpm install
corepack pnpm dev

# الخيار 2: اسمح للسكربتات للمستخدم الحالي فقط
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

> لا تستخدم `Set-ExecutionPolicy Unrestricted` على مستوى الجهاز.

---

## 4. خدمة الرؤية (Python)

من جذر المستودع:

```bash
cd services/vision

python -m venv .venv

# Windows
.venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install -r requirements-test.txt
.venv\Scripts\python -m pytest -q

# Linux/macOS
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements-test.txt
.venv/bin/python -m pytest -q
```

لتشغيل الخدمة:

```bash
# Windows
.venv\Scripts\python -m uvicorn service:app --reload --port 8000
# Linux/macOS
.venv/bin/python -m uvicorn service:app --reload --port 8000
```

ثم افتح <http://localhost:8000/health>.

### الاعتماديات الكاملة (YOLOv8)

`requirements.txt` يحتوي `ultralytics` و`torch` — وهي ثقيلة (عدة جيجابايت).
تُثبَّت فقط عند العمل على خط الأنابيب الفعلي (المرحلة 1):

```bash
.venv\Scripts\python -m pip install -r requirements.txt
```

### مشكلة شائعة: `No module named 'cv2'`

هذا هو سبب فشل الاختبار الوحيد سابقًا. الحل تثبيت OpenCV داخل البيئة
الافتراضية:

```bash
.venv\Scripts\python -m pip install opencv-python
```

`requirements-test.txt` يتضمّنها بالفعل، لذا تأكّد من استخدام
`.venv\Scripts\python -m pytest` وليس `pytest` العام.

---

## 5. البنية التحتية (Docker)

`docker-compose.yml` يشغّل:

| الخدمة | المنفذ | الغرض |
|---|---|---|
| Postgres/TimescaleDB | 5432 | قاعدة البيانات الرئيسية |
| Redis | 6379 | الكاش والطوابير |
| MinIO | 9000 / 9001 | تخزين الفيديوهات والتقارير |
| Keycloak | 8080 | المصادقة والصلاحيات |
| Mailhog | 1025 / 8025 | بريد تجريبي |
| Grafana | 3002 | لوحات المراقبة |
| Prometheus | 9090 | جمع المقاييس |
| go2rtc | 1984 / 8555 | hub الكاميرات |

```bash
pnpm infra:up
docker compose ps          # تأكّد أن الحالة healthy
pnpm infra:logs
pnpm infra:down
```

> **مهم:** يجب وجود `.env` قبل `infra:up`. ملف Compose يفشل عمدًا إذا كانت
> كلمات المرور غير محدّدة، حتى لا تُشغَّل الخدمات بأسرار معروفة.

### قاعدة بيانات Keycloak

`init-sql/00_databases.sql` ينشئ قاعدة `keycloak` منفصلة عند أول تشغيل للحاوية.
إذا كانت لديك بيانات قديمة في volume سابق، فلن يُنفَّذ السكربت. الحل:

```bash
docker compose down -v     # يحذف البيانات — للتطوير فقط!
pnpm infra:up
```

### ملاحظة عن PostGIS

صورة `timescale/timescaledb` قد لا تتضمّن PostGIS. إذا فشل `CREATE EXTENSION
postgis` في `01_schema.sql`، فإما:

1. استخدم صورة `timescale/timescaledb-ha` التي تتضمّن PostGIS، أو
2. احذف سطر PostGIS مؤقتًا إن لم تكن بحاجته (المرحلة 0 لا تحتاجه).

هذه النقطة موثّقة في خطة التطوير كخطر P0 ويجب حسمها قبل المرحلة 1.

---

## 6. التطبيقات في Docker

```bash
pnpm apps:up      # يبني api + web + vision
docker compose -f docker-compose.yml -f docker-compose.dev.yml ps
pnpm apps:down
```

- API: <http://localhost:3000/health>
- Web: <http://localhost:3001>
- Vision: <http://localhost:8000/health>

---

## 7. التحقق من سلامة الإعداد

نفّذ هذه الأوامر بالترتيب؛ يجب أن تنجح جميعها:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm -r --if-present lint
corepack pnpm -r --if-present test
corepack pnpm -r --if-present build

cd services/vision
.venv\Scripts\python -m pytest -q     # Windows
# .venv/bin/python -m pytest -q       # Linux/macOS
.venv\Scripts\python -m ruff check .
```

النتيجة المتوقعة حاليًا:

- JS/TS: بناء وفحص أنواع ناجح، واختبارات المجال خضراء.
- Python: **113 اختبارًا ناجحًا** (بعد إضافة اختبارات خدمة الصحة).

---

## 8. هيكل متغيّرات البيئة

| المتغيّر | الاستخدام |
|---|---|
| `POSTGRES_PASSWORD` | كلمة مرور Postgres (إلزامية) |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | بيانات MinIO (إلزامية) |
| `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` | مدير Keycloak (إلزامية) |
| `KEYCLOAK_ISSUER` / `KEYCLOAK_CLIENT_ID` | التحقق من التوكن في API |
| `DATABASE_URL` | اتصال API بقاعدة البيانات |
| `REDIS_URL` | اتصال الطوابير |
| `NEXT_PUBLIC_API_URL` | عنوان API من المتصفح |
| `VISION_URL` / `VISION_SERVICE_TOKEN` | اتصال API بخدمة الرؤية |
| `GRAFANA_ADMIN_PASSWORD` | مدير Grafana (إلزامية) |

> كل القيم في `.env.example` **للتطوير فقط**. قبل أي نشر: ولّد كلمات مرور
> عشوائية، وفعّل TLS، وراجع قسم الأمان في `docs/DEVELOPMENT_PLAN.md`.

---

## 9. استكشاف الأخطاء

| العرض | السبب المحتمل | الحل |
|---|---|---|
| `pnpm: command not found` | Corepack غير مفعّل | `corepack enable` أو استخدم `corepack pnpm` |
| `running scripts is disabled` | Execution Policy | راجع القسم 3 |
| `EADDRINUSE :3000/:3001` | خدمة أخرى تستخدم المنفذ | أوقفها أو غيّر `API_PORT` / `WEB_PORT` |
| `relation ... does not exist` | migrations لم تُنفَّذ | أعد إنشاء الحاوية أو نفّذ migrations |
| `cv2` غير موجود | pytest عام بدل بيئة `.venv` | استخدم `.venv\Scripts\python -m pytest` |
| فشل صحة Keycloak | قاعدة البيانات لم تُنشأ | راجع قسم قاعدة Keycloak |
| بطء أول تثبيت | تنزيل Node/Python حزم | طبيعي؛ استخدم cache في CI |

---

## 10. الخطوة التالية

بعد نجاح التحقق، انتقل إلى **المرحلة 1 — الشريحة العمودية MVP** في
[`DEVELOPMENT_PLAN.md`](DEVELOPMENT_PLAN.md): رفع فيديو → تحليل → تقرير محفوظ.

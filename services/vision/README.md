# Academy Vision — تحليل أداء كرة القدم والإنذار بالإصابات

أداة تتصل بكاميرات المراقبة في الأكاديميات الرياضية، تحلّل أداء اللاعبين لحظياً
(السرعة، الشوت، المسافة المقطوعة...) وتُنذر مبكراً بالإصابات المحتملة، مع تقارير
تفصيلية بعد كل جلسة.

## البنية المعمارية (طبقات)

```
capture  →  vision  →  analytics  →  injury  →  dashboard
(RTSP)      (كشف+وضعية+تتبّع)  (مقاييس)  (مخاطر)  (API+تقارير)
```

| الطبقة | المسؤولية | الحالة |
|--------|-----------|--------|
| `capture`   | الاتصال بكاميرات RTSP/ONVIF وإنتاج إطارات موقّتة | 🔨 قيد البناء |
| `vision`    | كشف اللاعبين (YOLO) + تقدير المفاصل + التتبّع | ⏳ مخطّط |
| `analytics` | السرعة/التسارع/الشوت/المسافة من مسارات اللاعبين | ⏳ مخطّط |
| `injury`    | كشف الأنماط الخطرة (زوايا الركبة، الإرهاق، الأحمال) | ⏳ مخطّط |
| `dashboard` | واجهة المدرّب + تنبيهات لحظية + تقارير الجلسة | ⏳ مخطّط |

## العقود بين الطبقات (Data Contracts)

كل الطبقات تتبادل الأنواع المعرّفة في `src/common/types.py`:
`Frame → list[Detection] → list[PlayerTrack] → SessionReport`.
هذا يسمح لكل عضو في الفريق أن يبني طبقته باستقلال ما دام يحترم هذه العقود.

## التشغيل

### الواجهة الرسومية (الأسهل)

```bash
pip install -r requirements.txt      # مرّة واحدة
python gui.py
```

نافذة سطح مكتب: اضغط «اختر فيديو…»، اضبط الخيارات (النموذج/الإطارات)، ثم «▶ حلّل الفيديو».
يجري التحليل في الخلفية وتظهر النتائج في جدول لكل لاعب + تنبيهات الإصابات.

### أ) فحص فيديو جاهز عبر سطر الأوامر

```bash
pip install -r requirements.txt          # مرّة واحدة (opencv + ultralytics)
python analyze_video.py <مسار_الفيديو>
```

أمثلة:
```bash
python analyze_video.py data/soccer.mp4
python analyze_video.py "C:/Users/me/Videos/match.mov" --stride 3 --max-frames 60
python analyze_video.py clip.mp4 --model m --output report.json   # نموذج أدقّ + حفظ JSON
```

يقبل أي مصدر يفتحه OpenCV: ملف (mp4/mov/avi...)، رابط RTSP، أو فهرس كاميرا.
أهم الخيارات: `--max-frames` عدد الإطارات، `--stride` كل كم إطار، `--start` إطار البداية،
`--model n|s|m|l` حجم الدقّة، `--output` حفظ JSON، `--no-motion` تعطيل تعويض الحركة،
`--jersey-ocr` قراءة أرقام القمصان (أبطأ، يحتاج `rapidocr-onnxruntime`).

لمعايرة الملعب بدقة (بدل تقدير طول اللاعب) مرّر 4 نقاط أرضية في ملف JSON:

```json
{ "pointsPx": [[120, 480], [880, 500], [900, 120], [100, 100]], "pitchLengthM": 105, "pitchWidthM": 68 }
```

```bash
python analyze_video.py data/soccer.mp4 --calibration pitch.json
```

### ب) بثّ مباشر متعدّد الكاميرات + API

```bash
cp config/config.example.yaml config/config.yaml   # ثم عدّل عناوين الكاميرات
python -m src.main                                  # معالجة لحظية + لوحة API
```

### ج) خدمة الفيديو المسجّل (FastAPI) + عامل Redis

```bash
# خدمة HTTP
python -m uvicorn service:app --port 8000

# عامل مستقل (اختياري — يحتاج Redis)
$env:REDIS_URL='redis://localhost:6379'   # PowerShell
python worker.py
```

بدون `REDIS_URL` تنفّذ الخدمة المهام داخليًا؛ ومعه تُحفظ حالة المهام في Redis
ويسحب العامل المهام من الطابور.

## فريق التطوير (وكلاء Claude)

- **feature-builder** — يبني الطبقات والميزات الجديدة.
- **bug-fixer** — يشخّص ويصلح الأخطاء فور ظهورها.
- **project-improver** — يراجع الأداء والأمان والبنية دورياً.

الإشراف والتكامل المعماري يتمّان مركزياً لضمان احترام العقود بين الطبقات.

# ربط كاميرات المراقبة العادية (CCTV) بالأداة

> **القيمة الفارقة:** أي أكاديمية لديها كاميرات CCTV/IP (هيكفجن، داهوا، ريولينك، تي بي لينك، أمكريست، SV3C) تحوّلها إلى **نظام تحليل فيديو كامل** — بلا شراء كاميرات متخصصة (Veo ~$600، PlaySight ~$3000).
> نحقق ذلك عبر محوّل وسائط **go2rtc** (مفتوح المصدر، صفر تبعيات) يحوّل RTSP → WebRTC (تأخير <0.5 ث) + HLS + لقطات، مع بوابة منطقية (`libs/domain/camera-gateway.ts`) تولّد إعداد الحاوية وتربط المقاطع بأحداث المباراة.

---

## المعمارية

```
كاميرات CCTV (RTSP/ONVIF) ──► حاوية camera-hub (go2rtc) ──► المتصفح
   ▲                                 │                      │
   │                                لقطات HLS               │
   │                                 │                      │
 بوابة الكاميرات (App)               │                      │
 ├─ سجلّ الكاميرات في DB (camera)     │                      │
 ├─ توليد camera-config.yml تلقائياً  │                      │
 ├─ ربط المقاطع بأحداث المباراة       │                      │
 └─ تخزين المقاطع في MinIO (video_clip)                      │
```

## التشغيل

```bash
# 1) شغّل البنية (postgres + redis + minio + go2rtc)
pnpm infra:up

# 2) جرّب go2rtc مباشرة (شبكة البث + الواجهة)
open http://localhost:1984        # لوحة go2rtc (بث مباشر + لقطات)

# 3) أضف كاميرا في التطبيق (سجلّ الكاميرات) — تُكتب camera-config.yml
#    والحاوية تعيد التحميل تلقائياً (-reload)
```

### عناوين RTSP لكل ماركة (يبنيه `buildRtspUrl` تلقائياً)

| الماركة | الرئيسي (main) | الفرعي (sub) |
|---|---|---|
| Hikvision | `rtsp://u:p@host:554/Streaming/Channels/101` | `.../Channels/102` |
| Dahua | `rtsp://u:p@host:554/cam/realmonitor?channel=1&subtype=0` | `subtype=1` |
| Reolink | `rtsp://u:p@host:554/h264Preview_01_main` | `h264Preview_01_sub` |
| TP-Link | `rtsp://u:p@host:554/stream1` | `stream2` |
| Amcrest | `rtsp://u:p@host:554/cam/realmonitor?channel=1&subtype=0` | `subtype=1` |
| SV3C | `rtsp://u:p@host:554/stream1` | — |

> `detectVendorFromUrl` يتعرّف على الماركة تلقائياً من عنوان RTSP عندما يلصق المستخدم عنواناً جاهزاً.

### روابط المشاهدة لكل كاميرا (`cameraStreamInfo` / `toSafeCamera`)

- **WebRTC** (لحظي): `http://hub:1984/webrtc?src=faa_cam-1`
- **HLS** (متوافق مع كل المتصفحات): `http://hub:1984/api/stream.m3u8?src=faa_cam-1`
- **لقطة** (لقطة الآن): `http://hub:1984/api/frame.jpeg?src=faa_cam-1`

---

## التقطيع الآلي بالربط بالأحداث

بوابة الكاميرات (`buildClipPlan`) تأخذ أحداث المباراة (`match_event` بـ minute/second)
وتنتج خطة مقاطع: لكل هدف/تسديدة/تصدي → مقطع يبدأ قبل اللحظة بـ 3 ثوانٍ ويستمر 10 ثوانٍ.
المقاطع تُخزَّن في جدول `video_clip` (مع match_id + eventType + clipUrl في MinIO).

## نطاق التردد والتخزين (`estimateBandwidth`)

- **main** 1080p ≈ 4 Mbps/كاميرا · **sub** 720p ≈ 1 Mbps/كاميرا
- التخزين المستمر ≈ 12.6 GB/كاميرا/أسبوع (main)
- توصية تلقائية: اربط **sub** للكاميرات كثيرة العدد أو اتصال محدود الرفع.

## الملاحظات

- كلمة المرور تُشفر في `camera.password_enc` ولا تُرسل للمتصفح أبداً (`toSafeCamera`).
- الـ ONVIF هو المصدر الأساسي (اكتشاف تلقائي لمسار البث) وRTSP احتياطي.
- go2rtc يعيد تحميل `camera-config.yml` تلقائياً عند تغييره (`-reload`).

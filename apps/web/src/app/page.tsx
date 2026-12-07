const steps = [
  {
    title: '١. سجّل اللاعب',
    description: 'أضف اللاعب ورقم قميصه. هذا الرقم هو مفتاح ربط الفيديو بملفه.',
    href: '/players',
    action: 'إدارة اللاعبين',
  },
  {
    title: '٢. حلّل فيديو مسجّلًا',
    description: 'أدخل مسار ملف الفيديو من الكاميرا، وشغّل التحليل. لا يحتاج بثًّا مباشرًا.',
    href: '/analysis',
    action: 'بدء تحليل',
  },
  {
    title: '٣. راجع النتيجة',
    description: 'عيّن المسارات لأسماء اللاعبين، واعتمد اللقطات المقترحة في ملف كل لاعب.',
    href: '/analysis',
    action: 'عرض النتائج',
  },
];

export default function HomePage() {
  return (
    <main className="shell">
      <header className="hero">
        <span className="badge">Recorded-first MVP</span>
        <h1>من فيديو الكاميرا إلى ملف اللاعب</h1>
        <p>
          حلّل فيديوهات المباريات والتدريبات المسجّلة، استخرج مقاييس كل لاعب،
          واقترح لقطاته المهمة — ثم احفظها في ملفه. البثّ المباشر لاحقًا.
        </p>
        <div className="hero-actions">
          <a className="button primary" href="/analysis">
            ابدأ تحليل فيديو
          </a>
          <a className="button" href="/players">
            سجل اللاعبين
          </a>
        </div>
      </header>

      <section className="grid" aria-label="خطوات العمل">
        {steps.map((step) => (
          <article className="card" key={step.title}>
            <h2>{step.title}</h2>
            <p>{step.description}</p>
            <a className="card-link" href={step.href}>
              {step.action} ←
            </a>
          </article>
        ))}
      </section>

      <section className="notice">
        <strong>ملاحظة:</strong> هذه النسخة تعالج ملف فيديو موجودًا على خادم
        الرؤية. رفع الملفات عبر المتصفح (MinIO) هو الخطوة التالية.
      </section>

      <footer className="footer">
        <span>النسخة 0.2.0 — مسار الفيديو المسجّل.</span>
        <span>API: {process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000'}</span>
      </footer>
    </main>
  );
}

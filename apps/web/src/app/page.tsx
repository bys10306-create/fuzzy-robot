const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

const cards = [
  {
    title: 'اللاعبون',
    description: 'سجلّ اللاعبين، المراكز، والبيانات الأساسية.',
    status: 'المرحلة 1',
  },
  {
    title: 'تحليل الفيديو',
    description: 'رفع مقطع، تشغيل محرك الرؤية، واستخراج المقاييس.',
    status: 'المرحلة 1',
  },
  {
    title: 'التقارير',
    description: 'تقرير جلسة لكل لاعب مع التنبيهات والتصدير.',
    status: 'المرحلة 1',
  },
  {
    title: 'الكاميرات',
    description: 'ربط كاميرات CCTV وبثّ مباشر عبر go2rtc.',
    status: 'المرحلة 2',
  },
];

export default function HomePage() {
  return (
    <main className="shell">
      <header className="hero">
        <span className="badge">Football Academy Analyzer</span>
        <h1>محلل أكاديميات كرة القدم</h1>
        <p>
          منصة عربية أولًا لتحليل الأداء، متابعة الأحمال، والإنذار المبكر
          بالإصابات — انطلاقًا من كاميرات المراقبة العادية.
        </p>
        <div className="hero-actions">
          <a className="button primary" href={`${apiUrl}/health`}>
            فحص الـ API
          </a>
          <a className="button" href="http://localhost:1984" target="_blank" rel="noreferrer">
            لوحة الكاميرات
          </a>
        </div>
      </header>

      <section className="grid" aria-label="وحدات المنصة">
        {cards.map((card) => (
          <article className="card" key={card.title}>
            <div className="card-head">
              <h2>{card.title}</h2>
              <span className="pill">{card.status}</span>
            </div>
            <p>{card.description}</p>
          </article>
        ))}
      </section>

      <footer className="footer">
        <span>النسخة 0.1.0 — المرحلة 0: الأساس جاهز.</span>
        <span>API: {apiUrl}</span>
      </footer>
    </main>
  );
}

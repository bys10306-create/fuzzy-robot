import type { Metadata } from 'next';
import { AuthNav } from './auth-nav';
import { NotificationsBell } from './notifications-bell';
import './globals.css';

export const metadata: Metadata = {
  title: 'محلل أكاديميات كرة القدم',
  description: 'منصة تحليل الأداء ومنع الإصابات لأكاديميات كرة القدم',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <header className="topbar">
          <a className="brand" href="/">
            <span className="brand-dot" />
            محلل الأكاديمية
          </a>
          <nav className="nav">
            <a href="/players">اللاعبون</a>
            <a href="/analysis">تحليل جديد</a>
            <a href="/alerts">التنبيهات</a>
            <NotificationsBell />
            <a href="/compare">مقارنة</a>
            <a href="/analysis">التقارير</a>
            <AuthNav />
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}

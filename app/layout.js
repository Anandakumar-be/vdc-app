import { Inter, Noto_Sans_Tamil } from 'next/font/google';
import '../styles/globals.css';
import AppShell from '../components/AppShell';

const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const notoSansTamil = Noto_Sans_Tamil({
  subsets: ['tamil'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-tamil',
  display: 'swap',
});

export const metadata = {
  title: 'Victoria Dental — Clinic Management System',
  description: 'Premium dental clinic management with Apple-inspired design. Manage patients, appointments, reminders, and more.',
  charset: 'utf-8',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${inter.variable} ${notoSansTamil.variable}`}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

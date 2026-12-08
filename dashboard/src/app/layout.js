import './globals.css';
import { ToastProvider } from '@/components/ToastProvider.jsx';

export const metadata = {
  title: {
    default: 'Orbit — Discord server dashboard',
    template: '%s · Orbit',
  },
  description: 'A modular Discord bot with a calm, powerful dashboard. Toggle every feature per server.',
  icons: {
    icon: '/favicon.svg',
  },
};

export const viewport = {
  themeColor: '#06B6D4',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}

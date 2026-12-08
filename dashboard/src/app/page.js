import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth.js';

export default async function HomePage() {
  const viewer = await getViewer();
  redirect(viewer ? '/servers' : '/login');
}

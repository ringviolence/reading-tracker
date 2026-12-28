import { redirect, notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { serializeSeries, seriesInclude } from '@/lib/series';
import SeriesDetailClient from './SeriesDetailClient';

export default async function SeriesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  const series = await prisma.series.findUnique({ where: { id }, include: seriesInclude });
  if (!series || series.userId !== user.id) notFound();

  return <SeriesDetailClient series={JSON.parse(JSON.stringify(serializeSeries(series)))} />;
}

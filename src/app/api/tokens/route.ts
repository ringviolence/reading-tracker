import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { generateApiToken, getCookieUser } from '@/lib/auth';

const tokenFields = {
  id: true,
  name: true,
  createdAt: true,
  lastUsedAt: true,
  revokedAt: true,
} as const;

export async function GET(request: NextRequest) {
  const user = await getCookieUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const tokens = await prisma.apiToken.findMany({
    where: { userId: user.id },
    select: tokenFields,
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json(tokens);
}

export async function POST(request: NextRequest) {
  const user = await getCookieUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) {
    return NextResponse.json({ error: 'Name is required (max 100 characters)' }, { status: 400 });
  }

  const { token, tokenHash } = generateApiToken();
  const apiToken = await prisma.apiToken.create({
    data: { userId: user.id, name, tokenHash },
    select: tokenFields,
  });

  // The plaintext token is returned only here and never stored.
  return NextResponse.json({ ...apiToken, token }, { status: 201 });
}

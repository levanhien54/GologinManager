import { readFileSync } from 'node:fs';
import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createPrismaClient } from '../database/prisma';

const prisma = createPrismaClient();

function readAdminPassword(): string {
  const passwordFile = process.env.SEED_ADMIN_PASSWORD_FILE?.trim();
  const password = passwordFile
    ? readFileSync(passwordFile, 'utf8').trimEnd()
    : process.env.SEED_ADMIN_PASSWORD || '';

  const knownPasswords = new Set(['admin@123456', 'password', 'changeme']);
  if (password.length < 12 || knownPasswords.has(password.toLowerCase())) {
    throw new Error('Admin bootstrap password must be non-default and at least 12 characters');
  }

  return password;
}

async function bootstrapAdmin(): Promise<void> {
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || 'admin@company.com';
  const adminUsername = process.env.SEED_ADMIN_USERNAME?.trim() || 'admin';
  const adminPasswordHash = await bcrypt.hash(readAdminPassword(), 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      username: adminUsername,
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
    create: {
      email: adminEmail,
      username: adminUsername,
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  const defaultGroups = [
    { name: 'Facebook E-Commerce', description: 'Profiles for Facebook ads & marketplace', color: '#1877F2' },
    { name: 'TikTok Creator', description: 'Profiles for TikTok affiliate & livestreams', color: '#FE2C55' },
    { name: 'Google Ads Multi', description: 'Profiles for Google search & display campaigns', color: '#4285F4' },
  ];

  for (const group of defaultGroups) {
    await prisma.profileGroup.upsert({
      where: { name: group.name },
      update: {},
      create: group,
    });
  }

  console.log(`Admin bootstrap completed for ${admin.email}`);
}

bootstrapAdmin()
  .catch((error: unknown) => {
    console.error('Admin bootstrap failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

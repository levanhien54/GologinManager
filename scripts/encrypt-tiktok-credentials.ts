#!/usr/bin/env tsx
/**
 * Idempotent migration script that encrypts legacy plaintext TikTok credentials.
 * Processes profiles in bounded batches using existing DATA_ENCRYPTION_KEY.
 * Recognizes already-encrypted values by AES-256-GCM format (iv:authTag:ciphertext).
 */

import { encryptSecret, decryptSecret } from '../src/backend/utils/crypto';
import { createPrismaClient } from '../src/backend/database/prisma';

const prisma = createPrismaClient();
const BATCH_SIZE = 50;
const ENCRYPTED_FORMAT = /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]{2,}$/;

interface CredentialStats {
  totalProfiles: number;
  processedBatches: number;
  encryptedFields: {
    twoFactorSecret: number;
    accountPassword: number;
    recoveryEmail: number;
  };
  skippedAlreadyEncrypted: number;
  skippedNull: number;
  errors: number;
}

function verifyEncryptedOrAbort(value: string, profileId: number, fieldName: string): boolean {
  if (!ENCRYPTED_FORMAT.test(value)) {
    return false;
  }
  try {
    decryptSecret(value);
    return true;
  } catch {
    throw new Error(
      `[Profile ${profileId}] ${fieldName} matches encrypted format but fails authentication; migration aborted to prevent data loss`,
    );
  }
}

function shouldEncrypt(value: string | null | undefined, profileId: number, fieldName: string): boolean {
  if (!value || typeof value !== 'string') return false;
  if (value === '') return false;
  if (verifyEncryptedOrAbort(value, profileId, fieldName)) return false;
  return true;
}

async function encryptBatch(offset: number, stats: CredentialStats): Promise<number> {
  const profiles = await prisma.profile.findMany({
    select: {
      id: true,
      twoFactorSecret: true,
      accountPassword: true,
      recoveryEmail: true,
    },
    skip: offset,
    take: BATCH_SIZE,
    orderBy: { id: 'asc' },
  });

  if (profiles.length === 0) {
    return 0;
  }

  for (const profile of profiles) {
    const updates: {
      twoFactorSecret?: string | null;
      accountPassword?: string | null;
      recoveryEmail?: string | null;
    } = {};
    let hasUpdates = false;

    if (shouldEncrypt(profile.twoFactorSecret, profile.id, 'twoFactorSecret')) {
      try {
        updates.twoFactorSecret = encryptSecret(profile.twoFactorSecret!);
        stats.encryptedFields.twoFactorSecret++;
        hasUpdates = true;
      } catch (error: unknown) {
        console.error(`[Profile ${profile.id}] Failed to encrypt twoFactorSecret:`, error instanceof Error ? error.message : 'Unknown error');
        stats.errors++;
      }
    } else if (profile.twoFactorSecret !== null && profile.twoFactorSecret !== undefined && profile.twoFactorSecret !== '') {
      stats.skippedAlreadyEncrypted++;
    } else if (profile.twoFactorSecret === null || profile.twoFactorSecret === '') {
      stats.skippedNull++;
    }

    if (shouldEncrypt(profile.accountPassword, profile.id, 'accountPassword')) {
      try {
        updates.accountPassword = encryptSecret(profile.accountPassword!);
        stats.encryptedFields.accountPassword++;
        hasUpdates = true;
      } catch (error: unknown) {
        console.error(`[Profile ${profile.id}] Failed to encrypt accountPassword:`, error instanceof Error ? error.message : 'Unknown error');
        stats.errors++;
      }
    } else if (profile.accountPassword !== null && profile.accountPassword !== undefined && profile.accountPassword !== '') {
      stats.skippedAlreadyEncrypted++;
    } else if (profile.accountPassword === null || profile.accountPassword === '') {
      stats.skippedNull++;
    }

    if (shouldEncrypt(profile.recoveryEmail, profile.id, 'recoveryEmail')) {
      try {
        updates.recoveryEmail = encryptSecret(profile.recoveryEmail!);
        stats.encryptedFields.recoveryEmail++;
        hasUpdates = true;
      } catch (error: unknown) {
        console.error(`[Profile ${profile.id}] Failed to encrypt recoveryEmail:`, error instanceof Error ? error.message : 'Unknown error');
        stats.errors++;
      }
    } else if (profile.recoveryEmail !== null && profile.recoveryEmail !== undefined && profile.recoveryEmail !== '') {
      stats.skippedAlreadyEncrypted++;
    } else if (profile.recoveryEmail === null || profile.recoveryEmail === '') {
      stats.skippedNull++;
    }

    if (hasUpdates) {
      try {
        await prisma.profile.update({
          where: { id: profile.id },
          data: updates,
        });
      } catch (error: unknown) {
        console.error(`[Profile ${profile.id}] Failed to persist encrypted credentials:`, error instanceof Error ? error.message : 'Unknown error');
        stats.errors++;
      }
    }
  }

  stats.processedBatches++;
  stats.totalProfiles += profiles.length;
  return profiles.length;
}

async function main(): Promise<void> {
  console.log('Starting TikTok credentials encryption migration...\n');

  if (!process.env.DATA_ENCRYPTION_KEY) {
    console.error('❌ DATA_ENCRYPTION_KEY environment variable is required');
    process.exit(1);
  }

  const stats: CredentialStats = {
    totalProfiles: 0,
    processedBatches: 0,
    encryptedFields: {
      twoFactorSecret: 0,
      accountPassword: 0,
      recoveryEmail: 0,
    },
    skippedAlreadyEncrypted: 0,
    skippedNull: 0,
    errors: 0,
  };

  let offset = 0;
  let processedCount: number;

  do {
    processedCount = await encryptBatch(offset, stats);
    offset += BATCH_SIZE;
    if (processedCount > 0) {
      console.log(`✓ Processed batch ${stats.processedBatches} (${stats.totalProfiles} profiles total)`);
    }
  } while (processedCount === BATCH_SIZE);

  const totalEncrypted = stats.encryptedFields.twoFactorSecret + stats.encryptedFields.accountPassword + stats.encryptedFields.recoveryEmail;

  console.log('\nMigration complete!\n');
  console.log('Summary:');
  console.log(`  Total profiles processed: ${stats.totalProfiles}`);
  console.log(`  Total fields encrypted: ${totalEncrypted}`);
  console.log(`    - twoFactorSecret: ${stats.encryptedFields.twoFactorSecret}`);
  console.log(`    - accountPassword: ${stats.encryptedFields.accountPassword}`);
  console.log(`    - recoveryEmail: ${stats.encryptedFields.recoveryEmail}`);
  console.log(`  Skipped (already encrypted): ${stats.skippedAlreadyEncrypted}`);
  console.log(`  Skipped (null/empty): ${stats.skippedNull}`);
  if (stats.errors > 0) {
    console.log(`  Errors: ${stats.errors}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error('❌ Migration failed:', error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });

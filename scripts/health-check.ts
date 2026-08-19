import dotenv from 'dotenv';
import { createPrismaClient } from '../src/backend/database/prisma';

dotenv.config();

const prisma = createPrismaClient();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runHealthCheck() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('🩺 GOLOGINMANAGER ENTERPRISE — DIAGNOSTIC HEALTH CHECK');
  console.log('═══════════════════════════════════════════════════════════════\n');

  let hasErrors = false;

  // 1. Check PostgreSQL Connection & Latency
  try {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const latency = Date.now() - start;
    console.log(`✅ [Database] PostgreSQL is CONNECTED (Latency: ${latency}ms)`);
  } catch (error: unknown) {
    console.error(`❌ [Database] PostgreSQL Connection FAILED: ${errorMessage(error)}`);
    hasErrors = true;
  }

  // 2. Check Database Table Counts
  try {
    const [profileCount, proxyCount, userCount, taskCount] = await Promise.all([
      prisma.profile.count(),
      prisma.proxy.count(),
      prisma.user.count(),
      prisma.automationTask.count(),
    ]);

    console.log(`📊 [Metrics] Data Summary:`);
    console.log(`   • Profiles: ${profileCount}`);
    console.log(`   • Proxies:  ${proxyCount}`);
    console.log(`   • Users:    ${userCount}`);
    console.log(`   • Tasks:    ${taskCount}`);
  } catch (error: unknown) {
    console.warn(`⚠️ [Metrics] Could not fetch table counts: ${errorMessage(error)}`);
    hasErrors = true;
  }

  // 3. Check Proxy Pool Health
  try {
    const activeProxies = await prisma.proxy.count({ where: { status: 'ACTIVE' } });
    const deadProxies = await prisma.proxy.count({ where: { status: 'DEAD' } });
    console.log(`🌐 [Proxy Pool] ${activeProxies} Active / ${deadProxies} Dead`);
  } catch (error: unknown) {
    console.warn(`⚠️ [Proxy Pool] Check failed: ${errorMessage(error)}`);
    hasErrors = true;
  }

  // 4. Check Master GoLogin Secret
  const masterKey = process.env.GOLOGIN_MASTER_API_KEY;
  if (masterKey && masterKey !== 'your_gologin_master_token_here') {
    console.log(`🔑 [Security] GoLogin Master Token is CONFIGURED`);
  } else {
    console.log('❌ [Security] GoLogin Master Token is not configured');
    hasErrors = true;
  }

  console.log('\n═══════════════════════════════════════════════════════════════');
  if (hasErrors) {
    console.log('❌ Diagnostic check finished with warnings/errors.');
  } else {
    console.log('🎉 Diagnostic check PASSED 100%! System is ready for production.');
  }
  console.log('═══════════════════════════════════════════════════════════════\n');

  await prisma.$disconnect();
  if (hasErrors) process.exitCode = 1;
}

void runHealthCheck().catch(async (error: unknown) => {
  console.error(`❌ Health check crashed: ${errorMessage(error)}`);
  process.exitCode = 1;
  await prisma.$disconnect().catch(() => undefined);
});

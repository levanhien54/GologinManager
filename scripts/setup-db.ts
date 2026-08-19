import { execSync } from 'child_process';
import dotenv from 'dotenv';
import { createPrismaClient } from '../src/backend/database/prisma';

dotenv.config();

const prisma = createPrismaClient();

async function main() {
  console.log('🚀 [Setup DB] Bắt đầu khởi tạo cơ sở dữ liệu GologinManager...');

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('❌ DATABASE_URL chưa được cấu hình trong file .env');
    process.exit(1);
  }

  try {
    // 1. Check Connection
    console.log('📡 Đang kết nối tới PostgreSQL...');
    await prisma.$connect();
    console.log('✅ Kết nối cơ sở dữ liệu thành công!');

    // 2. Generate Prisma Client
    console.log('⚙️ Đang sinh Prisma Client...');
    execSync('npx --no-install prisma generate', { stdio: 'inherit' });

    // 3. Apply committed migrations
    console.log('📦 Đang áp dụng Prisma migrations...');
    execSync('npx --no-install prisma migrate deploy', { stdio: 'inherit' });

    // 4. Seed Data
    console.log('🌱 Đang nạp dữ liệu mẫu ban đầu...');
    execSync('npx --no-install tsx prisma/seed.ts', { stdio: 'inherit' });

    console.log('\n🎉 [Setup DB] Cơ sở dữ liệu đã sẵn sàng 100% để vận hành!');
  } catch (error: unknown) {
    console.error(
      '❌ Lỗi khởi tạo cơ sở dữ liệu:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();

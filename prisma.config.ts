import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const FALLBACK_DATABASE_URL = 'postgresql://127.0.0.1:5432/gologin_manager_unconfigured';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? FALLBACK_DATABASE_URL,
  },
});

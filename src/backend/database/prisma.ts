import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const FALLBACK_DATABASE_URL = 'postgresql://127.0.0.1:5432/gologin_manager_unconfigured';

export function createPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  const url = connectionString?.trim() || FALLBACK_DATABASE_URL;
  return new PrismaClient({ adapter: new PrismaPg(url) });
}

interface PrismaRuntimeState {
  client: PrismaClient;
  disconnectPromise?: Promise<void>;
}

type PrismaRuntimeGlobal = typeof globalThis & {
  __gologinManagerPrismaRuntime?: PrismaRuntimeState;
};

const runtimeGlobal = globalThis as PrismaRuntimeGlobal;
const runtimeState = runtimeGlobal.__gologinManagerPrismaRuntime ?? {
  client: createPrismaClient(),
};

runtimeGlobal.__gologinManagerPrismaRuntime = runtimeState;

export const prisma = runtimeState.client;

export async function disconnectPrisma(): Promise<void> {
  runtimeState.disconnectPromise ??= prisma.$disconnect();
  await runtimeState.disconnectPromise;
}

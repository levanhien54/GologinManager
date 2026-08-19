import { PrismaClient } from '@prisma/client';

interface PrismaRuntimeState {
  client: PrismaClient;
  disconnectPromise?: Promise<void>;
}

type PrismaRuntimeGlobal = typeof globalThis & {
  __gologinManagerPrismaRuntime?: PrismaRuntimeState;
};

const runtimeGlobal = globalThis as PrismaRuntimeGlobal;
const runtimeState = runtimeGlobal.__gologinManagerPrismaRuntime ?? {
  client: new PrismaClient(),
};

runtimeGlobal.__gologinManagerPrismaRuntime = runtimeState;

export const prisma = runtimeState.client;

export async function disconnectPrisma(): Promise<void> {
  runtimeState.disconnectPromise ??= prisma.$disconnect();
  await runtimeState.disconnectPromise;
}

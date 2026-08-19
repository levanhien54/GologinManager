import { afterEach, describe, expect, it, vi } from 'vitest';

const prismaRuntimeMocks = vi.hoisted(() => {
  const disconnect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const client = { $disconnect: disconnect };
  const PrismaClient = vi.fn(function PrismaClientMock(_args?: unknown) {
    return client;
  });
  return { client, disconnect, PrismaClient };
});

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: vi.fn(function PrismaPgMock() {
    return {};
  }),
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: prismaRuntimeMocks.PrismaClient,
}));

type PrismaRuntimeGlobal = typeof globalThis & {
  __gologinManagerPrismaRuntime?: unknown;
};

function clearPrismaRuntime(): void {
  delete (globalThis as PrismaRuntimeGlobal).__gologinManagerPrismaRuntime;
}

afterEach(() => {
  clearPrismaRuntime();
  vi.clearAllMocks();
  vi.resetModules();
});

describe('backend Prisma runtime', () => {
  it('reuses one client when the module is evaluated more than once', async () => {
    clearPrismaRuntime();
    const firstRuntime = await import('../src/backend/database/prisma');
    vi.resetModules();
    const secondRuntime = await import('../src/backend/database/prisma');

    expect(firstRuntime.prisma).toBe(prismaRuntimeMocks.client);
    expect(secondRuntime.prisma).toBe(firstRuntime.prisma);
    expect(prismaRuntimeMocks.PrismaClient).toHaveBeenCalledTimes(1);
  });

  it('disconnects the shared client only once during concurrent shutdown paths', async () => {
    clearPrismaRuntime();
    const runtime = await import('../src/backend/database/prisma');

    await Promise.all([
      runtime.disconnectPrisma(),
      runtime.disconnectPrisma(),
      runtime.disconnectPrisma(),
    ]);

    expect(prismaRuntimeMocks.disconnect).toHaveBeenCalledTimes(1);
  });
});

import type { PrismaClient } from '@prisma/client';

export class DatabaseHealthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async assertReachable(): Promise<void> {
    await this.prisma.user.findFirst({ select: { id: true } });
  }
}

import { BadRequestException, ConflictException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import type { PrismaService } from '../../common/prisma.service.js';

export async function initializeAdministrator(
  db: PrismaService,
  username: string,
  password: string,
) {
  if (
    !/^[A-Za-z0-9_.@-]{3,64}$/.test(username) ||
    Buffer.byteLength(password) < 12 ||
    Buffer.byteLength(password) > 72
  ) {
    throw new BadRequestException('初始化账号名或密码长度不符合要求');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  return db.$transaction(async (tx) => {
    const result = await tx.user.createMany({
      data: [{ username, passwordHash, role: 'platform_admin' }],
      skipDuplicates: true,
    });
    const user = await tx.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, role: true, merchantId: true, status: true },
    });
    if (
      user.role !== 'platform_admin' ||
      user.merchantId !== null ||
      user.status !== 'active'
    ) {
      throw new ConflictException(
        '已有同名账号不可作为初始化管理员，未修改原账号',
      );
    }
    if (result.count)
      await tx.auditLog.create({
        data: { userId: user.id, action: 'auth.bootstrap', target: user.id },
      });
    return { created: result.count === 1, id: user.id };
  });
}

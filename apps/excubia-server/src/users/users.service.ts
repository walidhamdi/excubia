import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';

const BCRYPT_COST = 10;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.user.findMany({ orderBy: { name: 'asc' } });
  }

  async findOne(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async create(data: {
    name: string; email: string; phone?: string; password: string;
    role?: string; zone?: string; skills?: string[];
  }) {
    const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);
    return this.prisma.user.create({ data: { ...data, password: passwordHash } as any });
  }

  async update(id: string, data: any) {
    const next = { ...data };
    if (typeof next.password === 'string' && next.password.length > 0) {
      next.password = await bcrypt.hash(next.password, BCRYPT_COST);
    }
    return this.prisma.user.update({ where: { id }, data: next });
  }

  async delete(id: string) {
    return this.prisma.user.delete({ where: { id } });
  }
}
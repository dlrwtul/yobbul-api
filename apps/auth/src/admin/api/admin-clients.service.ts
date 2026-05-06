import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@app/prisma';

@Injectable()
export class AdminClientsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(f: { search?: string; page: number; limit: number }) {
    const where: any = { roles: { has: 'client' } };
    if (f.search) { where.OR = [{ firstName: { contains: f.search, mode: 'insensitive' } }, { lastName: { contains: f.search, mode: 'insensitive' } }, { phone: { contains: f.search } }]; }
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (f.page - 1) * f.limit, take: f.limit, include: { _count: { select: { clientOrders: true } }, clientOrders: { where: { paymentStatus: 'paid' }, select: { finalPrice: true } } } }),
      this.prisma.user.count({ where }),
    ]);
    return { data: users.map((u) => ({ id: u.id, name: u.firstName + ' ' + u.lastName, phone: u.phone, email: u.email || '', totalOrders: u._count.clientOrders, totalRevenue: u.clientOrders.reduce((s, o) => s + Number(o.finalPrice), 0), credits: Number(u.yobbulCredits), createdAt: u.createdAt.toISOString(), status: u.isActive ? 'active' : 'suspended' })), total };
  }

  async get(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { _count: { select: { clientOrders: true } }, clientOrders: { where: { paymentStatus: 'paid' }, select: { finalPrice: true } } } });
    if (!u) throw new NotFoundException('Client not found');
    return { id: u.id, name: u.firstName + ' ' + u.lastName, phone: u.phone, email: u.email || '', totalOrders: u._count.clientOrders, totalRevenue: u.clientOrders.reduce((s, o) => s + Number(o.finalPrice), 0), credits: Number(u.yobbulCredits), createdAt: u.createdAt.toISOString(), status: u.isActive ? 'active' : 'suspended' };
  }

  async credit(id: string, amount: number, _reason: string) {
    await this.prisma.user.update({ where: { id }, data: { yobbulCredits: { increment: amount } } });
    return { success: true };
  }

  async debit(id: string, amount: number, _reason: string) {
    await this.prisma.user.update({ where: { id }, data: { yobbulCredits: { decrement: amount } } });
    return { success: true };
  }

  async suspend(id: string, _body: { duration: number; reason: string }) {
    await this.prisma.user.update({ where: { id }, data: { isActive: false } });
    return { success: true };
  }
}

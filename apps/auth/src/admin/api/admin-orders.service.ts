import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import { Prisma } from '@prisma/client';
import type { JwtPayload } from '@app/common';

@Injectable()
export class AdminOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(filters: {
    status?: string[]; dateFrom?: string; dateTo?: string;
    paymentMethod?: string; search?: string; page: number; limit: number;
  }) {
    const where: Prisma.OrderWhereInput = {};
    if (filters.status?.length) where.status = { in: filters.status as any[] };
    if (filters.dateFrom) where.createdAt = { ...((where.createdAt as any) ?? {}), gte: new Date(filters.dateFrom) };
    if (filters.dateTo) where.createdAt = { ...((where.createdAt as any) ?? {}), lte: new Date(filters.dateTo) };
    if (filters.paymentMethod) where.paymentMethod = filters.paymentMethod as any;
    if (filters.search) {
      where.OR = [
        { id: { startsWith: filters.search } },
        { client: { phone: { contains: filters.search } } },
        { client: { firstName: { contains: filters.search, mode: 'insensitive' } } },
        { client: { lastName: { contains: filters.search, mode: 'insensitive' } } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: {
          client: { select: { id: true, firstName: true, lastName: true, phone: true, avatarUrl: true } },
          driver: { select: { id: true, vehicleType: true, user: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      data: data.map((o) => ({
        id: o.id,
        client: { id: o.client.id, name: `${o.client.firstName} ${o.client.lastName}`, phone: o.client.phone, avatar: o.client.avatarUrl },
        driver: o.driver ? { id: o.driver.id, name: `${o.driver.user.firstName} ${o.driver.user.lastName}`, phone: o.driver.user.phone, avatar: o.driver.user.avatarUrl, vehicle: o.driver.vehicleType } : null,
        status: o.status,
        amount: Number(o.finalPrice),
        paymentMethod: o.paymentMethod,
        zone: o.pickupAddress.split(',').pop()?.trim() ?? 'Dakar',
        createdAt: o.createdAt.toISOString(),
        eta: o.etaMinutes ? `${o.etaMinutes} min` : null,
        pickupAddress: o.pickupAddress,
        deliveryAddress: o.dropoffAddress,
      })),
      total,
    };
  }

  async getDetail(id: string) {
    const o = await this.prisma.order.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, firstName: true, lastName: true, phone: true, avatarUrl: true } },
        driver: { select: { id: true, vehicleType: true, user: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } } },
        payment: true,
      },
    });
    if (!o) throw new NotFoundException('Order not found');

    const timeline = [
      { status: 'pending', timestamp: o.createdAt.toISOString() },
      o.assignedAt ? { status: 'assigned', timestamp: o.assignedAt.toISOString() } : null,
      o.collectedAt ? { status: 'collected', timestamp: o.collectedAt.toISOString() } : null,
      o.deliveredAt ? { status: 'delivered', timestamp: o.deliveredAt.toISOString() } : null,
      o.status === 'cancelled' ? { status: 'cancelled', timestamp: o.updatedAt?.toISOString?.() ?? o.createdAt.toISOString(), note: o.cancelReason } : null,
    ].filter(Boolean);

    return {
      id: o.id,
      client: { id: o.client.id, name: `${o.client.firstName} ${o.client.lastName}`, phone: o.client.phone, avatar: o.client.avatarUrl },
      driver: o.driver ? { id: o.driver.id, name: `${o.driver.user.firstName} ${o.driver.user.lastName}`, phone: o.driver.user.phone, avatar: o.driver.user.avatarUrl, vehicle: o.driver.vehicleType } : null,
      status: o.status,
      amount: Number(o.finalPrice),
      paymentMethod: o.paymentMethod,
      zone: o.pickupAddress.split(',').pop()?.trim() ?? 'Dakar',
      createdAt: o.createdAt.toISOString(),
      eta: o.etaMinutes ? `${o.etaMinutes} min` : null,
      pickupAddress: o.pickupAddress,
      deliveryAddress: o.dropoffAddress,
      distance: Number(o.distanceKm ?? 0),
      timeline,
      photos: { pickup: o.packagePhotoUrl, delivery: o.proofPhotoUrl },
      notes: [],
      refundedAmount: o.payment?.refundedAt ? Number(o.payment.amount) : 0,
    };
  }

  async reassign(id: string, driverId: string) {
    return this.prisma.order.update({ where: { id }, data: { driverId, status: 'assigned', assignedAt: new Date() } });
  }

  async forceStatus(id: string, status: string, _note: string) {
    const data: any = { status };
    if (status === 'delivered') data.deliveredAt = new Date();
    if (status === 'collected') data.collectedAt = new Date();
    if (status === 'assigned') data.assignedAt = new Date();
    return this.prisma.order.update({ where: { id }, data });
  }

  async cancel(id: string, reason: string) {
    return this.prisma.order.update({ where: { id }, data: { status: 'cancelled', cancelledBy: 'system', cancelReason: reason } });
  }

  async refund(id: string, body: { amount: number; reason: string; reasonNote?: string; channel: string }) {
    await this.prisma.payment.update({
      where: { orderId: id },
      data: { status: 'refunded', refundedAt: new Date(), refundReason: `${body.reason}: ${body.reasonNote ?? ''}`.trim() },
    });
    return { success: true };
  }

  async addNote(id: string, text: string, user: JwtPayload) {
    return { id: crypto.randomUUID(), text, author: user.email ?? user.sub, createdAt: new Date().toISOString() };
  }
}

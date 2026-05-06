import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import { Prisma } from '@prisma/client';

@Injectable()
export class AdminDriversService {
  constructor(private readonly prisma: PrismaService) {}

  async list(f: { status?: string; level?: string; vehicleType?: string; minRating?: number; search?: string; page: number; limit: number }) {
    const where: Prisma.DriverWhereInput = {};
    if (f.status) where.status = f.status as any;
    if (f.level) where.level = f.level as any;
    if (f.vehicleType) where.vehicleType = f.vehicleType as any;
    if (f.minRating) where.rating = { gte: f.minRating };
    if (f.search) where.user = { OR: [{ firstName: { contains: f.search, mode: 'insensitive' } }, { lastName: { contains: f.search, mode: 'insensitive' } }, { phone: { contains: f.search } }] };
    const [data, total] = await Promise.all([
      this.prisma.driver.findMany({ where, include: { user: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } }, orderBy: { createdAt: 'desc' }, skip: (f.page - 1) * f.limit, take: f.limit }),
      this.prisma.driver.count({ where }),
    ]);
    return { data: data.map((d) => ({ id: d.id, name: d.user.firstName + ' ' + d.user.lastName, phone: d.user.phone, avatar: d.user.avatarUrl, status: d.status, rating: Number(d.rating), totalDeliveries: d.totalDeliveries, level: d.level, vehicleType: d.vehicleType, createdAt: d.createdAt.toISOString() })), total };
  }

  async getProfile(id: string) {
    const d = await this.prisma.driver.findUnique({ where: { id }, include: { user: { select: { firstName: true, lastName: true, phone: true, email: true, avatarUrl: true } }, kycDocument: true } });
    if (!d) throw new NotFoundException('Driver not found');
    const docs = d.kycDocument ? [d.kycDocument.cniRecto ? { type: 'cni_front', url: d.kycDocument.cniRecto, status: d.kycDocument.status === 'approved' ? 'approved' : 'pending', uploadedAt: d.kycDocument.createdAt.toISOString() } : null, d.kycDocument.cniVerso ? { type: 'cni_back', url: d.kycDocument.cniVerso, status: d.kycDocument.status === 'approved' ? 'approved' : 'pending', uploadedAt: d.kycDocument.createdAt.toISOString() } : null, d.kycDocument.insuranceUrl ? { type: 'insurance', url: d.kycDocument.insuranceUrl, status: d.kycDocument.status === 'approved' ? 'approved' : 'pending', uploadedAt: d.kycDocument.createdAt.toISOString() } : null].filter(Boolean) : [];
    return { id: d.id, name: d.user.firstName + ' ' + d.user.lastName, phone: d.user.phone, email: d.user.email || '', avatar: d.user.avatarUrl, status: d.status, rating: Number(d.rating), totalDeliveries: d.totalDeliveries, level: d.level, vehicleType: d.vehicleType, vehiclePlate: d.vehiclePlate || '', address: '', commission: Number(d.commissionRate), joinedAt: d.createdAt.toISOString(), createdAt: d.createdAt.toISOString(), documents: docs };
  }

  async setCommission(id: string, rate: number) { return this.prisma.driver.update({ where: { id }, data: { commissionRate: rate } }); }
  async changeStatus(id: string, body: { status: string; duration?: string; justification: string }) { return this.prisma.driver.update({ where: { id }, data: { status: body.status as any } }); }

  async getPerformance(id: string) {
    const d = await this.prisma.driver.findUnique({ where: { id }, select: { rating: true, completionRate: true, acceptanceRate: true, punctualityScore: true, totalDeliveries: true } });
    if (!d) throw new NotFoundException('Driver not found');
    const orders = await this.prisma.order.findMany({ where: { driverId: id, status: 'delivered', deliveredAt: { gte: new Date(Date.now() - 90 * 86400000) } }, select: { createdAt: true, deliveredAt: true, distanceKm: true }, orderBy: { deliveredAt: 'asc' } });
    const totalDist = orders.reduce((s, o) => s + Number(o.distanceKm || 0), 0);
    const avgTime = orders.length > 0 ? Math.round(orders.reduce((s, o) => s + (o.deliveredAt!.getTime() - o.createdAt.getTime()), 0) / orders.length / 60000) : 0;
    const hb = new Map<string, number>();
    for (const o of orders) { const dt = o.deliveredAt!.toISOString().slice(0, 10); hb.set(dt, (hb.get(dt) || 0) + 1); }
    return { stats: { avgRating: Number(d.rating), completionRate: Number(d.completionRate), acceptanceRate: Number(d.acceptanceRate), punctualityScore: Number(d.punctualityScore), speedScore: Math.min(100, Math.max(0, 100 - avgTime + 30)), totalDeliveries: d.totalDeliveries, totalDistance: Math.round(totalDist), avgDeliveryTime: avgTime }, deliveryHistory: Array.from(hb.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, deliveries]) => ({ date, deliveries })) };
  }

  async getMissions(id: string, p: { page: number; limit: number; month?: string }) {
    const where: Prisma.DriverEarningWhereInput = { driverId: id };
    if (p.month) { const [y, m] = p.month.split('-').map(Number); where.createdAt = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) }; }
    const [data, total, agg] = await Promise.all([this.prisma.driverEarning.findMany({ where, include: { order: { select: { id: true, distanceKm: true, createdAt: true, deliveredAt: true } } }, orderBy: { createdAt: 'desc' }, skip: (p.page - 1) * p.limit, take: p.limit }), this.prisma.driverEarning.count({ where }), this.prisma.driverEarning.aggregate({ where: { driverId: id }, _sum: { netAmount: true } })]);
    return { data: data.map((e) => ({ id: e.id, orderId: e.orderId, date: e.createdAt.toISOString(), amount: Number(e.netAmount), distance: Number(e.order.distanceKm || 0), duration: e.order.deliveredAt ? Math.round((e.order.deliveredAt.getTime() - e.order.createdAt.getTime()) / 60000) : 0 })), total, monthlyTotal: Number(agg._sum.netAmount || 0) };
  }

  async kycQueue() {
    const docs = await this.prisma.kycDocument.findMany({ where: { status: 'pending' }, include: { driver: { include: { user: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } } } }, orderBy: { createdAt: 'asc' } });
    return docs.map((d) => ({ id: d.id, driverId: d.driverId, driverName: d.driver.user.firstName + ' ' + d.driver.user.lastName, driverPhone: d.driver.user.phone, driverAvatar: d.driver.user.avatarUrl, submittedAt: d.createdAt.toISOString(), aiScore: Number(d.kycScore || 0), aiConfident: Number(d.kycScore || 0) >= 80, documents: [d.cniRecto ? { type: 'cni_front', url: d.cniRecto, status: 'pending', uploadedAt: d.createdAt.toISOString() } : null, d.cniVerso ? { type: 'cni_back', url: d.cniVerso, status: 'pending', uploadedAt: d.createdAt.toISOString() } : null, d.insuranceUrl ? { type: 'insurance', url: d.insuranceUrl, status: 'pending', uploadedAt: d.createdAt.toISOString() } : null].filter(Boolean), selfieUrl: d.selfieUrl, ocrData: null, status: d.status }));
  }

  async kycGet(id: string) {
    const d = await this.prisma.kycDocument.findUnique({ where: { id }, include: { driver: { include: { user: { select: { firstName: true, lastName: true, phone: true, avatarUrl: true } } } } } });
    if (!d) throw new NotFoundException('KYC not found');
    return { id: d.id, driverId: d.driverId, driverName: d.driver.user.firstName + ' ' + d.driver.user.lastName, driverPhone: d.driver.user.phone, driverAvatar: d.driver.user.avatarUrl, submittedAt: d.createdAt.toISOString(), aiScore: Number(d.kycScore || 0), aiConfident: Number(d.kycScore || 0) >= 80, documents: [d.cniRecto ? { type: 'cni_front', url: d.cniRecto, status: d.status, uploadedAt: d.createdAt.toISOString() } : null, d.cniVerso ? { type: 'cni_back', url: d.cniVerso, status: d.status, uploadedAt: d.createdAt.toISOString() } : null, d.insuranceUrl ? { type: 'insurance', url: d.insuranceUrl, status: d.status, uploadedAt: d.createdAt.toISOString() } : null].filter(Boolean), selfieUrl: d.selfieUrl, ocrData: null, status: d.status };
  }

  async approveKyc(id: string) { const kyc = await this.prisma.kycDocument.update({ where: { id }, data: { status: 'approved', reviewedAt: new Date() } }); await this.prisma.driver.update({ where: { id: kyc.driverId }, data: { status: 'active' } }); return { success: true }; }
  async rejectKyc(id: string, body: { reason: string; comment: string }) { await this.prisma.kycDocument.update({ where: { id }, data: { status: 'rejected', rejectionReason: body.reason + ': ' + body.comment, reviewedAt: new Date() } }); return { success: true }; }
}

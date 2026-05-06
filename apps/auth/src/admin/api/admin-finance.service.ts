import { Injectable } from '@nestjs/common';
import { PrismaService } from '@app/prisma';

@Injectable()
export class AdminFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async kpis() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart.getTime() - 7 * 86400000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yesterdayStart = new Date(todayStart.getTime() - 86400000);
    const lastWeekStart = new Date(weekStart.getTime() - 7 * 86400000);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const rev = async (from: Date, to: Date) => {
      const r = await this.prisma.order.aggregate({ where: { createdAt: { gte: from, lt: to }, paymentStatus: 'paid' }, _sum: { finalPrice: true } });
      return Number(r._sum.finalPrice || 0);
    };
    const comm = async (from: Date, to: Date) => {
      const r = await this.prisma.driverEarning.aggregate({ where: { createdAt: { gte: from, lt: to } }, _sum: { commission: true } });
      return Number(r._sum.commission || 0);
    };
    const payouts = async (from: Date, to: Date) => {
      const r = await this.prisma.driverEarning.aggregate({ where: { isPaid: true, paidAt: { gte: from, lt: to } }, _sum: { netAmount: true } });
      return Number(r._sum.netAmount || 0);
    };
    const refunds = async (from: Date, to: Date) => {
      const r = await this.prisma.payment.aggregate({ where: { status: 'refunded', refundedAt: { gte: from, lt: to } }, _sum: { amount: true } });
      return Number(r._sum.amount || 0);
    };

    const [dailyRev, yesterdayRev, weeklyRev, lastWeekRev, monthlyRev, lastMonthRev, monthlyComm, monthlyPay, monthlyRef] = await Promise.all([
      rev(todayStart, now), rev(yesterdayStart, todayStart), rev(weekStart, now), rev(lastWeekStart, weekStart),
      rev(monthStart, now), rev(lastMonthStart, monthStart), comm(monthStart, now), payouts(monthStart, now), refunds(monthStart, now),
    ]);

    const delta = (c: number, p: number) => p === 0 ? (c > 0 ? 100 : 0) : Math.round(((c - p) / p) * 100);

    return {
      dailyRevenue: dailyRev, weeklyRevenue: weeklyRev, monthlyRevenue: monthlyRev,
      monthlyCommissions: monthlyComm, monthlyPayouts: monthlyPay, monthlyRefunds: monthlyRef,
      dailyDelta: delta(dailyRev, yesterdayRev), weeklyDelta: delta(weeklyRev, lastWeekRev), monthlyDelta: delta(monthlyRev, lastMonthRev),
    };
  }

  async revenueChart(days: number) {
    const start = new Date(Date.now() - days * 86400000);
    const orders = await this.prisma.order.findMany({ where: { createdAt: { gte: start }, paymentStatus: 'paid' }, select: { createdAt: true, finalPrice: true } });
    const earnings = await this.prisma.driverEarning.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true, commission: true } });

    const revBuckets = new Map<string, number>();
    const commBuckets = new Map<string, number>();
    for (const o of orders) { const d = o.createdAt.toISOString().slice(0, 10); revBuckets.set(d, (revBuckets.get(d) || 0) + Number(o.finalPrice)); }
    for (const e of earnings) { const d = e.createdAt.toISOString().slice(0, 10); commBuckets.set(d, (commBuckets.get(d) || 0) + Number(e.commission)); }

    const allDates = new Set([...revBuckets.keys(), ...commBuckets.keys()]);
    return Array.from(allDates).sort().map((date) => ({ date, revenue: revBuckets.get(date) || 0, commissions: commBuckets.get(date) || 0 }));
  }

  async transactions(f: any) {
    const page = f.page ? +f.page : 1;
    const limit = f.limit ? +f.limit : 50;
    const where: any = {};
    if (f.status) where.status = f.status;
    if (f.paymentMethod) where.method = f.paymentMethod;
    if (f.dateFrom) where.createdAt = { ...(where.createdAt || {}), gte: new Date(f.dateFrom) };
    if (f.dateTo) where.createdAt = { ...(where.createdAt || {}), lte: new Date(f.dateTo) };

    const [data, total] = await Promise.all([
      this.prisma.payment.findMany({ where, include: { order: { select: { clientId: true, driverId: true, client: { select: { firstName: true, lastName: true } } } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.payment.count({ where }),
    ]);

    return { data: data.map((p) => ({ id: p.id, type: 'order_payment', orderId: p.orderId, clientId: p.order.clientId, clientName: p.order.client.firstName + ' ' + p.order.client.lastName, amount: Number(p.amount), paymentMethod: p.method, status: p.status === 'completed' ? 'success' : p.status, reference: p.externalRef || p.id, createdAt: p.createdAt.toISOString() })), total };
  }

  async pendingPayouts() {
    const drivers = await this.prisma.driver.findMany({
      where: { status: 'active', earnings: { some: { isPaid: false } } },
      include: { user: { select: { firstName: true, lastName: true, phone: true } }, earnings: { where: { isPaid: false }, select: { netAmount: true } } },
    });
    return drivers.filter((d) => d.earnings.reduce((s, e) => s + Number(e.netAmount), 0) >= 2000).map((d) => ({
      driverId: d.id, driverName: d.user.firstName + ' ' + d.user.lastName, driverPhone: d.user.phone,
      balance: d.earnings.reduce((s, e) => s + Number(e.netAmount), 0), lastPayoutAt: null, payoutStatus: 'idle',
    }));
  }

  async triggerPayout(driverId: string) {
    await this.prisma.driverEarning.updateMany({ where: { driverId, isPaid: false }, data: { isPaid: true, paidAt: new Date() } });
    return { status: 'success' };
  }

  async triggerAll() {
    const result = await this.prisma.driverEarning.updateMany({ where: { isPaid: false }, data: { isPaid: true, paidAt: new Date() } });
    return { triggered: result.count };
  }

  async promos(page: number, limit: number) {
    const [data, total] = await Promise.all([
      this.prisma.promoCode.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { _count: { select: { usages: true } } } }),
      this.prisma.promoCode.count(),
    ]);
    return { data: data.map((p) => ({ id: p.id, code: p.code, type: p.discountType, value: Number(p.discountValue), usageLimit: p.maxUsages, usageCount: p.usagesCount, conversionRate: p.maxUsages ? Math.round((p.usagesCount / p.maxUsages) * 100) : 0, expiresAt: p.validUntil?.toISOString() || null, targeting: 'all', active: p.isActive, createdAt: p.createdAt.toISOString() })), total };
  }

  async createPromo(body: any) {
    const promo = await this.prisma.promoCode.create({ data: { code: body.code, discountType: body.type, discountValue: body.value, maxUsages: body.usageLimit, validFrom: new Date(), validUntil: body.expiresAt ? new Date(body.expiresAt) : null, createdBy: 'admin' } });
    return { id: promo.id, code: promo.code, type: promo.discountType, value: Number(promo.discountValue), usageLimit: promo.maxUsages, usageCount: 0, conversionRate: 0, expiresAt: promo.validUntil?.toISOString() || null, targeting: 'all', active: true, createdAt: promo.createdAt.toISOString() };
  }

  async disablePromo(id: string) {
    await this.prisma.promoCode.update({ where: { id }, data: { isActive: false } });
    return { success: true };
  }
}

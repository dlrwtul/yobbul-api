import { Injectable } from '@nestjs/common';
import { PrismaService } from '@app/prisma';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getKpis() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart.getTime() - 86_400_000);

    const [
      activeOrders, yesterdayActiveOrders,
      activeDrivers, totalDrivers,
      todayDelivered, yesterdayDelivered,
      todayCreated, yesterdayCreated,
      todayDeliveredTimes, yesterdayDeliveredTimes,
      todayRevenue, yesterdayRevenue,
      openIncidents, yesterdayIncidents,
    ] = await Promise.all([
      this.prisma.order.count({ where: { status: { in: ['pending', 'searching', 'assigned', 'collecting', 'collected', 'delivering'] } } }),
      this.prisma.order.count({ where: { status: { in: ['pending', 'searching', 'assigned', 'collecting', 'collected', 'delivering'] }, createdAt: { gte: yesterdayStart, lt: todayStart } } }),
      this.prisma.driver.count({ where: { isOnline: true, status: 'active' } }),
      this.prisma.driver.count({ where: { status: 'active' } }),
      this.prisma.order.count({ where: { status: 'delivered', deliveredAt: { gte: todayStart } } }),
      this.prisma.order.count({ where: { status: 'delivered', deliveredAt: { gte: yesterdayStart, lt: todayStart } } }),
      this.prisma.order.count({ where: { createdAt: { gte: todayStart } } }),
      this.prisma.order.count({ where: { createdAt: { gte: yesterdayStart, lt: todayStart } } }),
      this.prisma.order.findMany({ where: { status: 'delivered', deliveredAt: { gte: todayStart } }, select: { createdAt: true, deliveredAt: true } }),
      this.prisma.order.findMany({ where: { status: 'delivered', deliveredAt: { gte: yesterdayStart, lt: todayStart } }, select: { createdAt: true, deliveredAt: true } }),
      this.prisma.order.aggregate({ where: { createdAt: { gte: todayStart }, paymentStatus: 'paid' }, _sum: { finalPrice: true } }),
      this.prisma.order.aggregate({ where: { createdAt: { gte: yesterdayStart, lt: todayStart }, paymentStatus: 'paid' }, _sum: { finalPrice: true } }),
      this.prisma.order.count({ where: { status: { in: ['failed', 'cancelled'] }, createdAt: { gte: todayStart } } }),
      this.prisma.order.count({ where: { status: { in: ['failed', 'cancelled'] }, createdAt: { gte: yesterdayStart, lt: todayStart } } }),
    ]);

    const avgTime = (orders: { createdAt: Date; deliveredAt: Date | null }[]) => {
      const valid = orders.filter((o) => o.deliveredAt);
      if (!valid.length) return 0;
      const total = valid.reduce((s, o) => s + (o.deliveredAt!.getTime() - o.createdAt.getTime()), 0);
      return Math.round(total / valid.length / 60_000);
    };

    const todayAvg = avgTime(todayDeliveredTimes);
    const yesterdayAvg = avgTime(yesterdayDeliveredTimes);
    const completionToday = todayCreated > 0 ? Math.round((todayDelivered / todayCreated) * 100) : 100;
    const completionYesterday = yesterdayCreated > 0 ? Math.round((yesterdayDelivered / yesterdayCreated) * 100) : 100;
    const todayRev = Number(todayRevenue._sum.finalPrice ?? 0);
    const yesterdayRev = Number(yesterdayRevenue._sum.finalPrice ?? 0);

    const delta = (curr: number, prev: number) =>
      prev === 0 ? (curr > 0 ? 100 : 0) : Math.round(((curr - prev) / prev) * 100);

    return {
      activeOrders: { value: activeOrders, delta: delta(activeOrders, yesterdayActiveOrders) },
      activeDrivers: { value: activeDrivers, total: totalDrivers },
      completionRate: { value: completionToday, delta: completionToday - completionYesterday },
      avgDeliveryTime: { value: todayAvg, delta: todayAvg - yesterdayAvg },
      dailyRevenue: { value: todayRev, delta: delta(todayRev, yesterdayRev) },
      openIncidents: { value: openIncidents, delta: openIncidents - yesterdayIncidents },
    };
  }

  async getOrdersTimeline(from: string, to: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 86_400_000);
    const end = to ? new Date(to) : new Date();
    const orders = await this.prisma.order.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { createdAt: true, status: true },
    });
    const buckets = new Map<string, { created: number; delivered: number }>();
    for (const o of orders) {
      const hour = `${String(o.createdAt.getHours()).padStart(2, '0')}:00`;
      const b = buckets.get(hour) ?? { created: 0, delivered: 0 };
      b.created++;
      if (o.status === 'delivered') b.delivered++;
      buckets.set(hour, b);
    }
    return Array.from(buckets.entries()).sort(([a], [b]) => a.localeCompare(b))
      .map(([hour, v]) => ({ hour, created: v.created, delivered: v.delivered }));
  }

  async getRevenue(from: string, to: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 30 * 86_400_000);
    const end = to ? new Date(to) : new Date();
    const orders = await this.prisma.order.findMany({
      where: { createdAt: { gte: start, lte: end }, paymentStatus: 'paid' },
      select: { createdAt: true, finalPrice: true },
    });
    const buckets = new Map<string, number>();
    for (const o of orders) {
      const date = o.createdAt.toISOString().slice(0, 10);
      buckets.set(date, (buckets.get(date) ?? 0) + Number(o.finalPrice));
    }
    return Array.from(buckets.entries()).sort(([a], [b]) => a.localeCompare(b))
      .map(([date, revenue]) => ({ date, revenue }));
  }

  async getPaymentBreakdown() {
    const payments = await this.prisma.payment.groupBy({
      by: ['method'],
      where: { status: 'completed' },
      _count: true,
      _sum: { amount: true },
    });
    return payments.map((p) => ({ method: p.method, count: p._count, amount: Number(p._sum.amount ?? 0) }));
  }

  async getLiveMap() {
    const drivers = await this.prisma.driver.findMany({
      where: { status: 'active' },
      select: {
        id: true, currentLat: true, currentLng: true, isOnline: true, vehicleType: true, rating: true,
        user: { select: { firstName: true, lastName: true } },
        driverOrders: { where: { status: { in: ['assigned', 'collecting', 'collected', 'delivering'] } }, take: 1, select: { id: true, status: true } },
      },
    });
    const pendingOrders = await this.prisma.order.findMany({
      where: { status: { in: ['pending', 'searching'] } },
      select: { id: true, pickupLat: true, pickupLng: true, dropoffLat: true, dropoffLng: true, status: true, etaMinutes: true, client: { select: { firstName: true, lastName: true } } },
    });
    return {
      drivers: drivers.filter((d) => d.currentLat && d.currentLng).map((d) => ({
        id: d.id, name: `${d.user.firstName} ${d.user.lastName}`, lat: Number(d.currentLat), lng: Number(d.currentLng),
        isOnline: d.isOnline, vehicleType: d.vehicleType, rating: Number(d.rating), activeOrder: d.driverOrders[0] ?? null,
      })),
      pendingOrders: pendingOrders.map((o) => ({
        id: o.id, client: `${o.client.firstName} ${o.client.lastName}`,
        pickupLat: Number(o.pickupLat), pickupLng: Number(o.pickupLng), dropoffLat: Number(o.dropoffLat), dropoffLng: Number(o.dropoffLng),
        status: o.status, eta: o.etaMinutes,
      })),
    };
  }
}

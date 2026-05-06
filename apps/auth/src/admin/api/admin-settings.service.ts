import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import type { JwtPayload } from '@app/common';

const DEFAULT_PRICING = {
  baseFare: 500, costPerKm: 150, costPerMinute: 25, minimumFare: 1000,
  surgePeak: 1.5, surgeRain: 1.3, surgeNight: 1.2,
  nightHourStart: 22, nightHourEnd: 6,
  platformFeePercent: 20, driverCommissionPercent: 80,
  cancellationFee: 300, peakHours: [{ start: '07:00', end: '09:00' }, { start: '17:00', end: '19:00' }],
};

const DEFAULT_AI = {
  dispatchWeightRating: 0.3, dispatchWeightDistance: 0.4, dispatchWeightAcceptance: 0.2, dispatchWeightSpeed: 0.1,
  fraudScoreThreshold: 60, fraudAutoRejectThreshold: 90,
  dispatchTimeoutSeconds: 30, etaToleranceMinutes: 10, etaBaseAccuracyFactor: 0.85,
};

@Injectable()
export class AdminSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getConfig(type: string) {
    const latest = await this.prisma.configSnapshot.findFirst({ where: { type }, orderBy: { createdAt: 'desc' } });
    if (latest) return latest.data;
    return type === 'pricing' ? DEFAULT_PRICING : DEFAULT_AI;
  }

  async saveConfig(type: string, data: any, user: JwtPayload) {
    await this.prisma.configSnapshot.create({ data: { type, data, savedBy: user.email || user.sub } });
    return data;
  }

  async getHistory() {
    const snapshots = await this.prisma.configSnapshot.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
    return snapshots.map((s) => ({ id: s.id, type: s.type, savedAt: s.createdAt.toISOString(), savedBy: s.savedBy, note: s.note, data: s.data }));
  }

  async restore(snapshotId: string) {
    const snapshot = await this.prisma.configSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) throw new NotFoundException('Snapshot not found');
    await this.prisma.configSnapshot.create({ data: { type: snapshot.type, data: snapshot.data as any, savedBy: 'restore', note: 'Restored from ' + snapshotId } });
    return snapshot.data;
  }
}

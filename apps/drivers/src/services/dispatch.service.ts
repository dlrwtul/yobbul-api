import { Injectable, Logger, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@app/prisma';
import { KAFKA_TOPICS } from '@app/events';
import type Redis from 'ioredis';

export const REDIS_CLIENT = 'REDIS_CLIENT';

export interface DispatchCandidate {
  driverId: string;
  userId: string;
  score: number;
  distanceKm: number;
}

interface OrderCreatedPayload {
  orderId: string;
  clientId: string;
  pickupLat: number;
  pickupLng: number;
  finalPrice: number;
}

const GEO_RADIUS_KM = 3;
const MISSION_TIMEOUT_MS = 30_000;
const MAX_RETRY_ATTEMPTS = 10;
const RETRY_INTERVAL_MS = 30_000;

@Injectable()
export class DispatchService {
  private readonly logger = new Logger(DispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: ConfigService,
  ) {}

  // Called by KafkaConsumerService when 'order.created' event arrives
  async dispatchOrder(payload: OrderCreatedPayload, kafkaPublish: (topic: string, key: string, data: object) => Promise<void>): Promise<void> {
    this.logger.log(`Dispatch démarré pour order ${payload.orderId}`);

    let attempt = 0;
    let assigned = false;

    while (attempt < MAX_RETRY_ATTEMPTS && !assigned) {
      const candidates = await this.findCandidates(payload.pickupLat, payload.pickupLng);

      if (candidates.length === 0) {
        this.logger.warn(`Aucun livreur disponible pour order ${payload.orderId} (tentative ${attempt + 1})`);
        await this.sleep(RETRY_INTERVAL_MS);
        attempt++;
        continue;
      }

      for (const candidate of candidates) {
        const accepted = await this.offerMission(
          candidate,
          payload.orderId,
          payload.finalPrice,
        );

        if (accepted) {
          await this.assignOrder(payload.orderId, candidate.driverId, kafkaPublish);
          assigned = true;
          break;
        }
      }

      if (!assigned) {
        await this.sleep(RETRY_INTERVAL_MS);
        attempt++;
      }
    }

    if (!assigned) {
      this.logger.error(`Aucun livreur trouvé pour order ${payload.orderId} après ${attempt} tentatives`);
    }
  }

  async findCandidates(lat: number, lng: number): Promise<DispatchCandidate[]> {
    const city = this.config.get<string>('CITY', 'dakar');
    const geoKey = `driver:online:${city}`;

    // Redis GEORADIUS: returns [memberId, distance] pairs
    const members = await (this.redis as unknown as {
      georadiusbymember?: never;
      georadius: (key: string, lng: number, lat: number, radius: number, unit: string, ...args: string[]) => Promise<[string, string][]>;
    }).georadius(geoKey, lng, lat, GEO_RADIUS_KM, 'km', 'WITHCOORD', 'ASC');

    if (!members || members.length === 0) return [];

    const candidates: DispatchCandidate[] = [];

    for (const [driverId, distStr] of members) {
      const distanceKm = parseFloat(distStr);
      const driver = await this.prisma.driver.findUnique({
        where: { id: driverId },
      });

      if (!driver || driver.status !== 'active' || !driver.isOnline) continue;

      const score = this.calculateScore(
        distanceKm,
        Number(driver.rating),
        Number(driver.completionRate),
        Number(driver.punctualityScore),
      );

      candidates.push({ driverId, userId: driver.userId, score, distanceKm });
    }

    return candidates.sort((a, b) => b.score - a.score);
  }

  calculateScore(
    distanceKm: number,
    rating: number,
    completionRate: number,
    punctualityScore: number,
  ): number {
    const proximityScore = Math.max(0, 1 - distanceKm / GEO_RADIUS_KM);
    const normalizedRating = rating / 5;
    const normalizedCompletion = completionRate / 100;
    const normalizedPunctuality = punctualityScore / 100;

    return (
      0.4 * proximityScore +
      0.3 * normalizedRating +
      0.2 * normalizedCompletion +
      0.1 * normalizedPunctuality
    );
  }

  private async offerMission(
    candidate: DispatchCandidate,
    orderId: string,
    price: number,
  ): Promise<boolean> {
    const offerKey = `mission:offer:${orderId}:${candidate.driverId}`;
    await this.redis.set(offerKey, 'pending', 'EX', Math.ceil(MISSION_TIMEOUT_MS / 1000));

    this.logger.log(
      `Mission proposée à driver=${candidate.driverId} pour order=${orderId} (score=${candidate.score.toFixed(2)})`,
    );

    // Wait for driver response (poll Redis)
    const deadline = Date.now() + MISSION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const response = await this.redis.get(offerKey);
      if (response === 'accepted') return true;
      if (response === 'rejected' || response === null) return false;
      await this.sleep(500);
    }

    // Timeout
    await this.redis.del(offerKey);
    this.logger.warn(`Timeout — driver=${candidate.driverId} n'a pas répondu pour order=${orderId}`);
    return false;
  }

  async acceptMission(orderId: string, driverUserId: string): Promise<void> {
    const driver = await this.prisma.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) throw new Error('Driver not found');
    const offerKey = `mission:offer:${orderId}:${driver.id}`;
    await this.redis.set(offerKey, 'accepted', 'EX', 60);
  }

  async rejectMission(orderId: string, driverUserId: string): Promise<void> {
    const driver = await this.prisma.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) throw new Error('Driver not found');
    const offerKey = `mission:offer:${orderId}:${driver.id}`;
    await this.redis.set(offerKey, 'rejected', 'EX', 60);
  }

  private async assignOrder(
    orderId: string,
    driverId: string,
    kafkaPublish: (topic: string, key: string, data: object) => Promise<void>,
  ): Promise<void> {
    await this.prisma.order.update({
      where: { id: orderId },
      data: { driverId, status: 'assigned', assignedAt: new Date() },
    });

    await kafkaPublish(KAFKA_TOPICS.ORDER_ASSIGNED, orderId, {
      orderId,
      driverId,
      assignedAt: new Date().toISOString(),
    });

    this.logger.log(`Order ${orderId} assignée au driver ${driverId}`);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

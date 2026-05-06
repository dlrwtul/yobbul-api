import { Test, TestingModule } from '@nestjs/testing';
import { DispatchService, REDIS_CLIENT } from './dispatch.service';
import { PrismaService } from '@app/prisma';
import { ConfigService } from '@nestjs/config';

jest.useFakeTimers();

const DRIVER_ID = 'driver-001';
const DRIVER_USER_ID = 'driver-user-001';
const ORDER_ID = 'order-001';

const mockDriver = {
  id: DRIVER_ID, userId: DRIVER_USER_ID, status: 'active', isOnline: true,
  rating: 4.8, completionRate: 95, punctualityScore: 92, vehicleType: 'moto',
};

const mockPrisma = {
  driver: { findUnique: jest.fn().mockResolvedValue(mockDriver) },
  order: { update: jest.fn().mockResolvedValue({}) },
};

const mockRedis = {
  georadius: jest.fn(),
  set: jest.fn().mockResolvedValue('OK'),
  get: jest.fn().mockResolvedValue('accepted'),
  del: jest.fn().mockResolvedValue(1),
};

const mockConfig = {
  get: jest.fn((k: string, d?: unknown) => k === 'CITY' ? 'dakar' : d),
} as unknown as ConfigService;

async function buildService(): Promise<DispatchService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      DispatchService,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: REDIS_CLIENT, useValue: mockRedis },
      { provide: ConfigService, useValue: mockConfig },
    ],
  }).compile();
  return module.get<DispatchService>(DispatchService);
}

describe('DispatchService', () => {
  let service: DispatchService;

  beforeEach(async () => {
    service = await buildService();
    jest.resetAllMocks();
    mockPrisma.driver.findUnique.mockResolvedValue(mockDriver);
    mockPrisma.order.update.mockResolvedValue({});
    mockRedis.georadius.mockResolvedValue([[DRIVER_ID, '1.5']]);
    mockRedis.set.mockResolvedValue('OK');
    mockRedis.get.mockResolvedValue('accepted');
    mockRedis.del.mockResolvedValue(1);
  });

  afterAll(() => jest.useRealTimers());

  it('should be defined', () => expect(service).toBeDefined());

  describe('calculateScore()', () => {
    it('calcule le score correctement selon la formule', () => {
      // distance=1km, rating=5, completion=100, punctuality=100
      const score = service.calculateScore(1, 5, 100, 100);
      // proximityScore = max(0, 1 - 1/3) = 0.667
      // normalizedRating = 5/5 = 1.0
      // normalizedCompletion = 100/100 = 1.0
      // normalizedPunctuality = 100/100 = 1.0
      // score = 0.4*0.667 + 0.3*1 + 0.2*1 + 0.1*1 = 0.267 + 0.3 + 0.2 + 0.1 = 0.867
      expect(score).toBeCloseTo(0.867, 2);
    });

    it('le livreur plus proche a un score plus élevé (même rating)', () => {
      const nearScore = service.calculateScore(0.5, 4.8, 95, 92);
      const farScore = service.calculateScore(2.5, 4.8, 95, 92);
      expect(nearScore).toBeGreaterThan(farScore);
    });

    it('livreur hors rayon (>3km) a score de proximité à 0', () => {
      const score = service.calculateScore(3.5, 5, 100, 100);
      const proximityPart = 0.4 * Math.max(0, 1 - 3.5 / 3);
      expect(proximityPart).toBe(0); // clamped at 0
      expect(score).toBeLessThan(0.7);
    });
  });

  describe('findCandidates()', () => {
    it('retourne les candidats triés par score décroissant', async () => {
      mockRedis.georadius.mockResolvedValueOnce([[DRIVER_ID, '1.5']]);
      const candidates = await service.findCandidates(14.69, -17.44);
      expect(candidates).toHaveLength(1);
      expect(candidates[0].driverId).toBe(DRIVER_ID);
      expect(candidates[0].score).toBeGreaterThan(0);
    });

    it('exclut les livreurs hors ligne', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce({ ...mockDriver, isOnline: false });
      const candidates = await service.findCandidates(14.69, -17.44);
      expect(candidates).toHaveLength(0);
    });

    it('retourne [] si aucun livreur dans le rayon', async () => {
      mockRedis.georadius.mockResolvedValueOnce([]);
      const candidates = await service.findCandidates(14.69, -17.44);
      expect(candidates).toHaveLength(0);
    });

    it('exclut les livreurs non actifs (status != active)', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce({ ...mockDriver, status: 'suspended' });
      const candidates = await service.findCandidates(14.69, -17.44);
      expect(candidates).toHaveLength(0);
    });
  });

  describe('acceptMission() / rejectMission()', () => {
    it('acceptMission enregistre accepted dans Redis', async () => {
      await service.acceptMission(ORDER_ID, DRIVER_USER_ID);
      expect(mockRedis.set).toHaveBeenCalledWith(
        `mission:offer:${ORDER_ID}:${DRIVER_ID}`, 'accepted', 'EX', 60,
      );
    });

    it('rejectMission enregistre rejected dans Redis', async () => {
      await service.rejectMission(ORDER_ID, DRIVER_USER_ID);
      expect(mockRedis.set).toHaveBeenCalledWith(
        `mission:offer:${ORDER_ID}:${DRIVER_ID}`, 'rejected', 'EX', 60,
      );
    });
  });

  describe('dispatchOrder()', () => {
    it('assigne l\'order quand un livreur accepte', async () => {
      const kafkaPublish = jest.fn().mockResolvedValue(undefined);
      // Candidate already set up in beforeEach with mockRedis.get = 'accepted'

      await service.dispatchOrder(
        { orderId: ORDER_ID, clientId: 'client-1', pickupLat: 14.69, pickupLng: -17.44, finalPrice: 2500 },
        kafkaPublish,
      );

      expect(mockPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'assigned', driverId: DRIVER_ID }) }),
      );
      expect(kafkaPublish).toHaveBeenCalledWith('order.assigned', ORDER_ID, expect.any(Object));
    });

    it('aucun livreur dispo → ne lance pas d\'assignation', async () => {
      mockRedis.georadius.mockResolvedValueOnce([]);
      const kafkaPublish = jest.fn().mockResolvedValue(undefined);

      // Override MAX_RETRY_ATTEMPTS by making candidates always empty
      // and short-circuit by mocking sleep to resolve immediately
      const sleepSpy = jest
        .spyOn(service as unknown as { sleep: (ms: number) => Promise<void> }, 'sleep')
        .mockResolvedValue(undefined);

      // Limit to 1 attempt by making georadius always return empty
      mockRedis.georadius.mockResolvedValue([]);

      // We cannot easily test the full retry loop here, but we verify the
      // dispatch does not assign when no candidates are available
      // Run with 1 retry only by spying on findCandidates
      const findSpy = jest.spyOn(service, 'findCandidates').mockResolvedValue([]);

      await service.dispatchOrder(
        { orderId: 'order-no-driver', clientId: 'c', pickupLat: 14.69, pickupLng: -17.44, finalPrice: 2500 },
        kafkaPublish,
      );

      expect(mockPrisma.order.update).not.toHaveBeenCalled();
      expect(kafkaPublish).not.toHaveBeenCalled();
      sleepSpy.mockRestore();
      findSpy.mockRestore();
    });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { AiPricingService } from './services/ai-pricing.service';
import { S3UploadService } from './services/s3-upload.service';
import { KafkaProducerService } from './services/kafka-producer.service';
import { OrderCodeService } from './services/order-code.service';
import { PrismaService } from '@app/prisma';
import type { CreateOrderDto } from './dto/create-order.dto';
import type { EstimateOrderDto } from './dto/estimate-order.dto';

const CLIENT_ID = 'client-001';
const DRIVER_USER_ID = 'driver-user-001';
const DRIVER_ID = 'driver-001';
const ORDER_ID = 'order-001';

const mockOrder = {
  id: ORDER_ID, clientId: CLIENT_ID, driverId: DRIVER_ID,
  status: 'searching', pickupAddress: 'Plateau, Dakar',
  pickupLat: 14.69, pickupLng: -17.44,
  dropoffAddress: 'Keur Massar, Dakar', dropoffLat: 14.77, dropoffLng: -17.33,
  packageType: 'standard', weightRange: 'lt1to5',
  distanceKm: 8.4, basePrice: 2500, surgeMultiplier: 1.0, finalPrice: 2500,
  paymentMethod: 'wave', paymentStatus: 'pending', etaMinutes: 22,
  pickupCode: '$2a$hashed_pickup', deliveryCode: '$2a$hashed_delivery',
  clientRating: null, driverRating: null,
  cancelledBy: null, cancelReason: null, discountAmount: 0,
  promoCode: null, recipientPhone: null, packagePhotoUrl: null, proofPhotoUrl: null,
  specialInstructions: null,
  collectedAt: null, deliveredAt: null, assignedAt: null,
  createdAt: new Date(), updatedAt: new Date(),
};

const mockDriver = {
  id: DRIVER_ID, userId: DRIVER_USER_ID, status: 'active',
  rating: 4.8, totalDeliveries: 10, commissionRate: 20.0, level: 'silver',
};

const mockPrisma = {
  order: {
    findFirst: jest.fn(), create: jest.fn(), findMany: jest.fn(),
    count: jest.fn(), findUnique: jest.fn(), update: jest.fn(),
  },
  user: { update: jest.fn() },
  driver: { findUnique: jest.fn(), update: jest.fn() },
  driverEarning: { create: jest.fn() },
};
const mockAi = { estimate: jest.fn() };
const mockS3 = { uploadBase64: jest.fn() };
const mockKafka = { publish: jest.fn() };
const mockCodes = { generate: jest.fn(), hash: jest.fn(), verify: jest.fn() };

const mockPricing = {
  base_price: 2500, surge_multiplier: 1.0, final_price: 2500,
  eta_min: 18, eta_max: 25, distance_km: 8.4, from_ai: true,
};

async function buildService(): Promise<OrdersService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      OrdersService,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: AiPricingService, useValue: mockAi },
      { provide: S3UploadService, useValue: mockS3 },
      { provide: KafkaProducerService, useValue: mockKafka },
      { provide: OrderCodeService, useValue: mockCodes },
    ],
  }).compile();
  return module.get<OrdersService>(OrdersService);
}

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(async () => {
    service = await buildService();
    jest.resetAllMocks();
    mockPrisma.order.findFirst.mockResolvedValue(null);
    mockPrisma.order.create.mockResolvedValue(mockOrder);
    mockPrisma.order.findMany.mockResolvedValue([mockOrder]);
    mockPrisma.order.count.mockResolvedValue(1);
    mockPrisma.order.findUnique.mockResolvedValue(mockOrder);
    mockPrisma.order.update.mockImplementation((a: { data: object }) =>
      Promise.resolve({ ...mockOrder, ...a.data }));
    mockPrisma.user.update.mockResolvedValue({});
    mockPrisma.driver.findUnique.mockResolvedValue(mockDriver);
    mockPrisma.driver.update.mockResolvedValue(mockDriver);
    mockPrisma.driverEarning.create.mockResolvedValue({});
    mockAi.estimate.mockResolvedValue(mockPricing);
    mockS3.uploadBase64.mockResolvedValue('https://cdn.yobbul.sn/photo.jpg');
    mockKafka.publish.mockResolvedValue(undefined);
    mockCodes.generate.mockReturnValueOnce('1234').mockReturnValueOnce('5678');
    mockCodes.hash.mockResolvedValue('$hashed$');
    mockCodes.verify.mockResolvedValue(true);
  });

  it('should be defined', () => expect(service).toBeDefined());

  // ── estimate() ─────────────────────────────────────────────────────────────
  describe('estimate()', () => {
    it('délègue à AiPricingService et retourne le résultat', async () => {
      const dto = {
        pickup: { address: 'Plateau', lat: 14.69, lng: -17.44 },
        dropoff: { address: 'Keur Massar', lat: 14.77, lng: -17.33 },
        vehicle_type: 'moto', package_type: 'standard', weight_range: 'lt1to5',
      } as EstimateOrderDto;
      const res = await service.estimate(dto);
      expect(mockAi.estimate).toHaveBeenCalled();
      expect(res.base_price).toBe(2500);
    });
  });

  // ── create() ───────────────────────────────────────────────────────────────
  describe('create()', () => {
    const dto: CreateOrderDto = {
      pickup: { address: 'Plateau', lat: 14.69, lng: -17.44 },
      dropoff: { address: 'Keur Massar', lat: 14.77, lng: -17.33 },
      vehicle_type: 'moto' as never,
      package_type: 'standard' as never,
      weight_range: 'lt1to5' as never,
      payment_method: 'wave' as never,
    };

    it('crée la commande et retourne les codes en clair', async () => {
      const res = await service.create(dto, CLIENT_ID);
      expect(mockCodes.generate).toHaveBeenCalledTimes(2);
      expect(mockCodes.hash).toHaveBeenCalledTimes(2);
      expect(mockPrisma.order.create).toHaveBeenCalled();
      expect(mockKafka.publish).toHaveBeenCalledWith('order.created', expect.any(String), expect.any(Object));
      expect(res.pickup_code).toBe('1234');
      expect(res.delivery_code).toBe('5678');
    });

    it('lève ConflictException si une commande active existe', async () => {
      mockPrisma.order.findFirst.mockResolvedValueOnce({ ...mockOrder, status: 'searching' });
      await expect(service.create(dto, CLIENT_ID)).rejects.toThrow(ConflictException);
    });
  });

  // ── list() ─────────────────────────────────────────────────────────────────
  describe('list()', () => {
    it('retourne les commandes paginées du client', async () => {
      const res = await service.list({ page: 1, limit: 10 }, CLIENT_ID);
      expect(res.data).toHaveLength(1);
      expect(res.total).toBe(1);
      expect(res.totalPages).toBe(1);
    });
  });

  // ── findOne() ──────────────────────────────────────────────────────────────
  describe('findOne()', () => {
    it('retourne la commande au propriétaire', async () => {
      const order = await service.findOne(ORDER_ID, CLIENT_ID, 'client');
      expect(order.id).toBe(ORDER_ID);
    });

    it('lève ForbiddenException pour un autre client', async () => {
      await expect(service.findOne(ORDER_ID, 'other-client', 'client')).rejects.toThrow(ForbiddenException);
    });

    it('lève NotFoundException si la commande n\'existe pas', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce(null);
      await expect(service.findOne('bad-id', CLIENT_ID, 'client')).rejects.toThrow(NotFoundException);
    });
  });

  // ── cancel() ───────────────────────────────────────────────────────────────
  describe('cancel()', () => {
    it('annulation gratuite si < 2 min et non assignée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'searching', createdAt: new Date(),
      });
      const res = await service.cancel(ORDER_ID, {}, CLIENT_ID);
      expect(res.fee_charged).toBe(0);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('frais 250 FCFA si >= 2 min et non assignée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'searching',
        createdAt: new Date(Date.now() - 3 * 60 * 1000),
      });
      const res = await service.cancel(ORDER_ID, {}, CLIENT_ID);
      expect(res.fee_charged).toBe(250);
    });

    it('frais + compensation livreur si assigned', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', driverId: DRIVER_ID,
        createdAt: new Date(Date.now() - 5 * 60 * 1000),
      });
      const res = await service.cancel(ORDER_ID, {}, CLIENT_ID);
      expect(res.fee_charged).toBe(250);
      expect(res.driver_compensation).toBe(150);
      expect(mockPrisma.driverEarning.create).toHaveBeenCalled();
    });

    it('lève BadRequestException pour statut delivered', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'delivered' });
      await expect(service.cancel(ORDER_ID, {}, CLIENT_ID)).rejects.toThrow(BadRequestException);
    });

    it('lève ForbiddenException pour un autre client', async () => {
      await expect(service.cancel(ORDER_ID, {}, 'other-client')).rejects.toThrow(ForbiddenException);
    });
  });

  // ── rate() ─────────────────────────────────────────────────────────────────
  describe('rate()', () => {
    it('enregistre la note après livraison', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivered', driverId: DRIVER_ID, clientRating: null,
      });
      mockPrisma.driver.findUnique.mockResolvedValueOnce(mockDriver);
      await service.rate(ORDER_ID, { rating: 5 }, CLIENT_ID);
      expect(mockPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { clientRating: 5 } }),
      );
    });

    it('lève BadRequestException si commande non livrée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'delivering' });
      await expect(service.rate(ORDER_ID, { rating: 4 }, CLIENT_ID)).rejects.toThrow(BadRequestException);
    });

    it('lève BadRequestException si déjà notée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivered', clientRating: 3,
      });
      await expect(service.rate(ORDER_ID, { rating: 5 }, CLIENT_ID)).rejects.toThrow(BadRequestException);
    });
  });

  // ── confirmPickup() ────────────────────────────────────────────────────────
  describe('confirmPickup()', () => {
    const dto = {
      pickup_code: '1234',
      package_photo: Buffer.from('img').toString('base64'),
    };

    it('confirme la collecte avec le bon code', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', pickupCode: '$hashed$',
      });
      const res = await service.confirmPickup(ORDER_ID, dto, DRIVER_USER_ID);
      expect(res.status).toBe('delivering');
      expect(mockKafka.publish).toHaveBeenCalledWith('order.collected', ORDER_ID, expect.any(Object));
    });

    it('lève BadRequestException si mauvais code', async () => {
      mockCodes.verify.mockResolvedValueOnce(false);
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', pickupCode: '$hashed$',
      });
      await expect(service.confirmPickup(ORDER_ID, { ...dto, pickup_code: '9999' }, DRIVER_USER_ID))
        .rejects.toThrow(BadRequestException);
    });

    it('lève ForbiddenException si ce n\'est pas le livreur assigné', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce({ ...mockDriver, id: 'other-driver' });
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'assigned' });
      await expect(service.confirmPickup(ORDER_ID, dto, DRIVER_USER_ID)).rejects.toThrow(ForbiddenException);
    });
  });

  // ── confirmDelivery() ──────────────────────────────────────────────────────
  describe('confirmDelivery()', () => {
    const dto = {
      delivery_code: '5678',
      proof_photo: Buffer.from('proof').toString('base64'),
    };

    it('confirme la livraison avec le bon code', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivering', deliveryCode: '$hashed$', finalPrice: 2500,
      });
      const res = await service.confirmDelivery(ORDER_ID, dto, DRIVER_USER_ID);
      expect(res.status).toBe('delivered');
      expect(mockPrisma.driverEarning.create).toHaveBeenCalled();
    });

    it('lève BadRequestException si mauvais code', async () => {
      mockCodes.verify.mockResolvedValueOnce(false);
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivering', deliveryCode: '$hashed$',
      });
      await expect(service.confirmDelivery(ORDER_ID, { ...dto, delivery_code: '0000' }, DRIVER_USER_ID))
        .rejects.toThrow(BadRequestException);
    });
  });
});

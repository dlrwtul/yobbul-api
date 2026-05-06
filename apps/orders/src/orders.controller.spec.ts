import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { generateKeyPairSync, randomUUID } from 'crypto';
import * as request from 'supertest';

import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AiPricingService } from './services/ai-pricing.service';
import { S3UploadService } from './services/s3-upload.service';
import { KafkaProducerService } from './services/kafka-producer.service';
import { OrderCodeService } from './services/order-code.service';
import { JwtVerifyGuard, RolesGuard, AllExceptionsFilter } from '@app/common';
import { PrismaService } from '@app/prisma';

// ─── RSA keys ─────────────────────────────────────────────────────────────────
const { privateKey: PRIVATE_KEY, publicKey: PUBLIC_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// ─── Test IDs ─────────────────────────────────────────────────────────────────
const CLIENT_ID = 'client-uuid-001';
const CLIENT2_ID = 'client-uuid-002';
const DRIVER_USER_ID = 'driver-user-uuid-001';
const DRIVER_ID = 'driver-uuid-001';
const ORDER_ID = 'order-uuid-001';
const PICKUP_CODE_PLAIN = '1234';
const DELIVERY_CODE_PLAIN = '5678';
const HASHED_PICKUP = '$2a$10$hashed_pickup_code_placeholder_';
const HASHED_DELIVERY = '$2a$10$hashed_delivery_code_placeholder';

// ─── Fixtures ─────────────────────────────────────────────────────────────────
const baseOrder = {
  id: ORDER_ID, clientId: CLIENT_ID, driverId: DRIVER_ID,
  status: 'searching', pickupAddress: '12 Rue Carnot, Dakar',
  pickupLat: 14.6928, pickupLng: -17.4467,
  dropoffAddress: 'Keur Massar, Dakar', dropoffLat: 14.7706, dropoffLng: -17.3272,
  packageType: 'standard', weightRange: 'lt1to5', specialInstructions: null,
  packagePhotoUrl: null, distanceKm: 8.4, basePrice: 2500,
  surgeMultiplier: 1.0, finalPrice: 2500, paymentMethod: 'wave',
  paymentStatus: 'pending', etaMinutes: 22,
  pickupCode: HASHED_PICKUP, deliveryCode: HASHED_DELIVERY,
  clientRating: null, driverRating: null,
  cancelledBy: null, cancelReason: null, discountAmount: 0,
  promoCode: null, recipientPhone: null, proofPhotoUrl: null,
  collectedAt: null, deliveredAt: null, assignedAt: null,
  createdAt: new Date(), updatedAt: new Date(),
};

const mockDriver = {
  id: DRIVER_ID, userId: DRIVER_USER_ID, status: 'active',
  rating: 4.8, totalDeliveries: 50, commissionRate: 20.0, level: 'gold', vehicleType: 'moto',
};

// ─── Mock objects (mutated by beforeEach) ─────────────────────────────────────
let mockOrder = { ...baseOrder };

const mockPrisma = {
  order: {
    findFirst: jest.fn(),
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  user: { update: jest.fn() },
  driver: { findUnique: jest.fn(), update: jest.fn() },
  driverEarning: { create: jest.fn() },
};

const mockAi = { estimate: jest.fn() };
const mockS3 = { uploadBase64: jest.fn() };
const mockKafka = { publish: jest.fn() };
const mockCodes = { generate: jest.fn(), hash: jest.fn(), verify: jest.fn() };

// ─── Request payloads ─────────────────────────────────────────────────────────
const estimatePayload = {
  pickup: { address: '12 Rue Carnot, Dakar', lat: 14.6928, lng: -17.4467 },
  dropoff: { address: 'Keur Massar, Dakar', lat: 14.7706, lng: -17.3272 },
  vehicle_type: 'moto', package_type: 'standard', weight_range: 'lt1to5',
};
const createPayload = { ...estimatePayload, payment_method: 'wave' };

// ─── App factory ───────────────────────────────────────────────────────────────
async function buildApp(): Promise<{ app: INestApplication; jwt: JwtService }> {
  const module: TestingModule = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        privateKey: PRIVATE_KEY, publicKey: PUBLIC_KEY,
        signOptions: { algorithm: 'RS256', expiresIn: '1h' },
        verifyOptions: { algorithms: ['RS256'] },
      }),
    ],
    controllers: [OrdersController],
    providers: [
      OrdersService, Reflector,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: AiPricingService, useValue: mockAi },
      { provide: S3UploadService, useValue: mockS3 },
      { provide: KafkaProducerService, useValue: mockKafka },
      { provide: OrderCodeService, useValue: mockCodes },
      JwtVerifyGuard, RolesGuard,
    ],
  }).compile();

  const jwt = module.get<JwtService>(JwtService);
  const app = module.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return { app, jwt };
}

// ─── Tests ─────────────────────────────────────────────────────────────────────
describe('Orders — Supertest Integration', () => {
  let app: INestApplication;
  let clientToken: string;
  let client2Token: string;
  let driverToken: string;

  beforeAll(async () => {
    const { app: a, jwt } = await buildApp();
    app = a;
    const sign = (sub: string, roles: string[]) =>
      jwt.sign({ sub, phone: '+221771234567', roles, jti: randomUUID() });
    clientToken = sign(CLIENT_ID, ['client']);
    client2Token = sign(CLIENT2_ID, ['client']);
    driverToken = sign(DRIVER_USER_ID, ['driver']);
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    mockOrder = { ...baseOrder };

    mockPrisma.order.findFirst.mockResolvedValue(null);
    mockPrisma.order.create.mockResolvedValue(mockOrder);
    mockPrisma.order.findMany.mockResolvedValue([mockOrder]);
    mockPrisma.order.count.mockResolvedValue(1);
    mockPrisma.order.findUnique.mockResolvedValue(mockOrder);
    mockPrisma.order.update.mockImplementation((args: { data: object }) =>
      Promise.resolve({ ...mockOrder, ...args.data }));
    mockPrisma.user.update.mockResolvedValue({});
    mockPrisma.driver.findUnique.mockResolvedValue(mockDriver);
    mockPrisma.driver.update.mockResolvedValue(mockDriver);
    mockPrisma.driverEarning.create.mockResolvedValue({});

    mockAi.estimate.mockResolvedValue({
      base_price: 2500, surge_multiplier: 1.0, final_price: 2500,
      eta_min: 18, eta_max: 25, distance_km: 8.4, from_ai: true,
    });
    mockS3.uploadBase64.mockResolvedValue('https://cdn.yobbul.sn/photo.jpg');
    mockKafka.publish.mockResolvedValue(undefined);
    mockCodes.generate.mockReturnValueOnce(PICKUP_CODE_PLAIN).mockReturnValueOnce(DELIVERY_CODE_PLAIN);
    mockCodes.hash.mockResolvedValue(HASHED_PICKUP);
    mockCodes.verify.mockResolvedValue(true);
  });

  // ── POST /orders/estimate ───────────────────────────────────────────────────
  describe('POST /api/v1/orders/estimate', () => {
    it('retourne prix + ETA depuis l\'IA', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/orders/estimate')
        .set('Authorization', `Bearer ${clientToken}`)
        .send(estimatePayload).expect(200);
      expect(res.body.base_price).toBe(2500);
      expect(res.body.from_ai).toBe(true);
    });

    it('retourne un fallback si l\'IA est indisponible', async () => {
      mockAi.estimate.mockResolvedValueOnce({
        base_price: 2100, surge_multiplier: 1.0, final_price: 2100,
        eta_min: 21, eta_max: 30, distance_km: 8.4, from_ai: false,
      });
      const res = await request(app.getHttpServer())
        .post('/api/v1/orders/estimate')
        .set('Authorization', `Bearer ${clientToken}`)
        .send(estimatePayload).expect(200);
      expect(res.body.from_ai).toBe(false);
      expect(res.body.base_price).toBe(2100);
    });

    it('retourne 401 sans token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/orders/estimate').send(estimatePayload).expect(401);
    });

    it('retourne 400 pour un payload incomplet', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/orders/estimate')
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ pickup: estimatePayload.pickup }).expect(400);
    });
  });

  // ── POST /orders ────────────────────────────────────────────────────────────
  describe('POST /api/v1/orders', () => {
    it('crée la commande avec pickup_code et delivery_code retournés', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${clientToken}`)
        .send(createPayload).expect(201);

      expect(res.body.order).toHaveProperty('id');
      expect(res.body.order.clientId).toBe(CLIENT_ID);
      expect(res.body.pickup_code).toBe(PICKUP_CODE_PLAIN);
      expect(res.body.delivery_code).toBe(DELIVERY_CODE_PLAIN);
      expect(mockKafka.publish).toHaveBeenCalledWith(
        'order.created', expect.any(String),
        expect.objectContaining({ clientId: CLIENT_ID }),
      );
    });

    it('retourne 409 si une commande active existe déjà', async () => {
      mockPrisma.order.findFirst.mockResolvedValueOnce({ ...mockOrder, status: 'searching' });
      const res = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${clientToken}`)
        .send(createPayload).expect(409);
      expect(res.body.message).toContain('active');
    });

    it('retourne 403 pour un livreur (rôle insuffisant)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${driverToken}`)
        .send(createPayload).expect(403);
    });
  });

  // ── GET /orders ─────────────────────────────────────────────────────────────
  describe('GET /api/v1/orders', () => {
    it('retourne l\'historique paginé', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/orders')
        .set('Authorization', `Bearer ${clientToken}`).expect(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.total).toBe(1);
    });

    it('accepte un filtre par status', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/orders?status=delivered')
        .set('Authorization', `Bearer ${clientToken}`).expect(200);
      expect(mockPrisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: 'delivered' }) }),
      );
    });
  });

  // ── GET /orders/:id ─────────────────────────────────────────────────────────
  describe('GET /api/v1/orders/:id', () => {
    it('retourne la commande à son propriétaire', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/orders/${ORDER_ID}`)
        .set('Authorization', `Bearer ${clientToken}`).expect(200);
      expect(res.body.id).toBe(ORDER_ID);
    });

    it('retourne 403 pour un autre client (accès interdit)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/orders/${ORDER_ID}`)
        .set('Authorization', `Bearer ${client2Token}`).expect(403);
      expect(res.body.message).toContain('Accès refusé');
    });

    it('retourne 404 si la commande n\'existe pas', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce(null);
      await request(app.getHttpServer())
        .get('/api/v1/orders/unknown-id')
        .set('Authorization', `Bearer ${clientToken}`).expect(404);
    });
  });

  // ── PATCH /orders/:id/cancel ────────────────────────────────────────────────
  describe('PATCH /api/v1/orders/:id/cancel', () => {
    it('annulation GRATUITE < 2 min et statut searching', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'searching', createdAt: new Date(),
      });
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/cancel`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ reason: 'Changement de plan' }).expect(200);
      expect(res.body.fee_charged).toBe(0);
      expect(res.body.driver_compensation).toBe(0);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('frais 250 FCFA si > 2 min et statut searching', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'searching',
        createdAt: new Date(Date.now() - 5 * 60 * 1000),
      });
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/cancel`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({}).expect(200);
      expect(res.body.fee_charged).toBe(250);
      expect(res.body.driver_compensation).toBe(0);
    });

    it('frais 250 FCFA + compensation 150 FCFA driver si statut assigned', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', driverId: DRIVER_ID,
        createdAt: new Date(Date.now() - 10 * 60 * 1000),
      });
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/cancel`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({}).expect(200);
      expect(res.body.fee_charged).toBe(250);
      expect(res.body.driver_compensation).toBe(150);
      expect(mockPrisma.driverEarning.create).toHaveBeenCalled();
    });

    it('retourne 400 si commande déjà livrée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'delivered' });
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/cancel`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({}).expect(400);
      expect(res.body.message).toContain('delivered');
    });

    it('retourne 400 si commande en livraison (delivering)', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'delivering' });
      await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/cancel`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({}).expect(400);
    });
  });

  // ── PATCH /orders/:id/rate ──────────────────────────────────────────────────
  describe('PATCH /api/v1/orders/:id/rate', () => {
    it('note 5 étoiles après livraison → OK', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivered', driverId: DRIVER_ID, clientRating: null,
      });
      mockPrisma.driver.findUnique.mockResolvedValueOnce(mockDriver);

      await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/rate`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ rating: 5, tags: ['Ponctuel'], comment: 'Super' }).expect(200);

      expect(mockPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { clientRating: 5 } }),
      );
    });

    it('retourne 400 sur commande non livrée', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({ ...mockOrder, status: 'delivering' });
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/rate`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ rating: 4 }).expect(400);
      expect(res.body.message).toContain('livrées');
    });

    it('retourne 403 pour un autre client', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivered', clientRating: null,
      });
      await request(app.getHttpServer())
        .patch(`/api/v1/orders/${ORDER_ID}/rate`)
        .set('Authorization', `Bearer ${client2Token}`)
        .send({ rating: 3 }).expect(403);
    });
  });

  // ── POST /orders/:id/confirm-pickup ─────────────────────────────────────────
  describe('POST /api/v1/orders/:id/confirm-pickup', () => {
    const pickupPayload = {
      pickup_code: PICKUP_CODE_PLAIN,
      package_photo: Buffer.from('fake-image-data').toString('base64'),
    };

    it('confirme le pickup avec le bon code → status delivering', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', pickupCode: HASHED_PICKUP,
      });
      const res = await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-pickup`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send(pickupPayload).expect(200);

      expect(mockCodes.verify).toHaveBeenCalledWith(PICKUP_CODE_PLAIN, HASHED_PICKUP);
      expect(mockKafka.publish).toHaveBeenCalledWith(
        'order.collected', ORDER_ID, expect.objectContaining({ orderId: ORDER_ID }),
      );
    });

    it('retourne 400 avec mauvais code de collecte', async () => {
      mockCodes.verify.mockResolvedValueOnce(false);
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', pickupCode: HASHED_PICKUP,
      });
      const res = await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-pickup`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ ...pickupPayload, pickup_code: '9999' }).expect(400);
      expect(res.body.message).toContain('incorrect');
    });

    it('retourne 403 si ce n\'est pas le livreur assigné', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce({ ...mockDriver, id: 'other-driver' });
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'assigned', driverId: DRIVER_ID,
      });
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-pickup`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send(pickupPayload).expect(403);
    });

    it('retourne 403 si un client tente de confirmer', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-pickup`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send(pickupPayload).expect(403);
    });
  });

  // ── POST /orders/:id/confirm-delivery ───────────────────────────────────────
  describe('POST /api/v1/orders/:id/confirm-delivery', () => {
    const deliveryPayload = {
      delivery_code: DELIVERY_CODE_PLAIN,
      proof_photo: Buffer.from('fake-proof-image').toString('base64'),
    };

    it('confirme la livraison → status delivered + gain créé', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivering', deliveryCode: HASHED_DELIVERY, finalPrice: 2500,
      });
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-delivery`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send(deliveryPayload).expect(200);

      expect(mockPrisma.driverEarning.create).toHaveBeenCalled();
      expect(mockPrisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { totalDeliveries: { increment: 1 } } }),
      );
      expect(mockKafka.publish).toHaveBeenCalledWith(
        'order.delivered', ORDER_ID, expect.anything(),
      );
    });

    it('retourne 400 avec mauvais code de livraison', async () => {
      mockCodes.verify.mockResolvedValueOnce(false);
      mockPrisma.order.findUnique.mockResolvedValueOnce({
        ...mockOrder, status: 'delivering', deliveryCode: HASHED_DELIVERY,
      });
      const res = await request(app.getHttpServer())
        .post(`/api/v1/orders/${ORDER_ID}/confirm-delivery`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ ...deliveryPayload, delivery_code: '0000' }).expect(400);
      expect(res.body.message).toContain('incorrect');
    });
  });
});

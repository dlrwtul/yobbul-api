import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { generateKeyPairSync, randomUUID } from 'crypto';
import * as request from 'supertest';

import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { JwtVerifyGuard, RolesGuard, AllExceptionsFilter } from '@app/common';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const DRIVER_USER_ID = 'driver-user-001';
const mockProfile = { id: 'driver-001', userId: DRIVER_USER_ID, status: 'active' };

const mockService = {
  register: jest.fn().mockResolvedValue(mockProfile),
  getProfile: jest.fn().mockResolvedValue(mockProfile),
  goOnline: jest.fn().mockResolvedValue({ status: 'online' }),
  goOffline: jest.fn().mockResolvedValue({ status: 'offline' }),
  updateLocation: jest.fn().mockResolvedValue({ updated: true }),
  acceptMission: jest.fn().mockResolvedValue({ accepted: true }),
  rejectMission: jest.fn().mockResolvedValue({ rejected: true }),
};

async function buildApp(): Promise<{ app: INestApplication; jwt: JwtService }> {
  const module: TestingModule = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        privateKey, publicKey,
        signOptions: { algorithm: 'RS256', expiresIn: '1h' },
        verifyOptions: { algorithms: ['RS256'] },
      }),
    ],
    controllers: [DriversController],
    providers: [
      { provide: DriversService, useValue: mockService },
      JwtVerifyGuard, RolesGuard, Reflector,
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

describe('DriversController', () => {
  let app: INestApplication;
  let driverToken: string;
  let clientToken: string;

  beforeAll(async () => {
    const { app: a, jwt } = await buildApp();
    app = a;
    const sign = (sub: string, roles: string[]) =>
      jwt.sign({ sub, phone: '+221771234567', roles, jti: randomUUID() });
    driverToken = sign(DRIVER_USER_ID, ['driver']);
    clientToken = sign('client-001', ['client']);
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    mockService.register.mockResolvedValue(mockProfile);
    mockService.getProfile.mockResolvedValue(mockProfile);
    mockService.goOnline.mockResolvedValue({ status: 'online' });
    mockService.goOffline.mockResolvedValue({ status: 'offline' });
    mockService.updateLocation.mockResolvedValue({ updated: true });
    mockService.acceptMission.mockResolvedValue({ accepted: true });
    mockService.rejectMission.mockResolvedValue({ rejected: true });
  });

  it('should be defined', () => expect(app).toBeDefined());

  describe('POST /drivers/register', () => {
    const payload = {
      vehicle_type: 'moto', cni_recto: 'base64', cni_verso: 'base64', selfie: 'base64',
    };

    it('crée le profil livreur', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/drivers/register')
        .set('Authorization', `Bearer ${driverToken}`)
        .send(payload).expect(201);
      expect(res.body.id).toBe('driver-001');
    });

    it('retourne 401 sans token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/drivers/register').send(payload).expect(401);
    });
  });

  describe('GET /drivers/me', () => {
    it('retourne le profil du livreur connecté', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/drivers/me')
        .set('Authorization', `Bearer ${driverToken}`).expect(200);
      expect(res.body.userId).toBe(DRIVER_USER_ID);
    });

    it('retourne 403 pour un client', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/drivers/me')
        .set('Authorization', `Bearer ${clientToken}`).expect(403);
    });
  });

  describe('PUT /drivers/me/online', () => {
    it('passe le livreur online', async () => {
      const res = await request(app.getHttpServer())
        .put('/api/v1/drivers/me/online')
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ lat: 14.69, lng: -17.44 }).expect(200);
      expect(res.body.status).toBe('online');
    });
  });

  describe('PUT /drivers/me/offline', () => {
    it('passe le livreur offline', async () => {
      const res = await request(app.getHttpServer())
        .put('/api/v1/drivers/me/offline')
        .set('Authorization', `Bearer ${driverToken}`).expect(200);
      expect(res.body.status).toBe('offline');
    });
  });

  describe('PUT /drivers/me/location', () => {
    it('met à jour la position', async () => {
      const res = await request(app.getHttpServer())
        .put('/api/v1/drivers/me/location')
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ lat: 14.69, lng: -17.44 }).expect(200);
      expect(res.body.updated).toBe(true);
    });
  });

  describe('POST /drivers/missions/:id/accept', () => {
    it('le livreur accepte la mission → event Kafka publié', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/drivers/missions/order-1/accept')
        .set('Authorization', `Bearer ${driverToken}`).expect(200);
      expect(res.body.accepted).toBe(true);
      expect(mockService.acceptMission).toHaveBeenCalledWith('order-1', DRIVER_USER_ID);
    });
  });

  describe('POST /drivers/missions/:id/reject', () => {
    it('le livreur refuse la mission avec motif', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/drivers/missions/order-1/reject')
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ reason: 'Trop loin' }).expect(200);
      expect(res.body.rejected).toBe(true);
    });
  });
});

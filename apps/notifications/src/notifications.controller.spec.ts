import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { generateKeyPairSync, randomUUID } from 'crypto';
import * as request from 'supertest';

import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { JwtVerifyGuard, RolesGuard, AllExceptionsFilter } from '@app/common';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const mockService = {
  bulkPush: jest.fn().mockResolvedValue({ sent: 2, target: 'all_clients', recipients: 2 }),
};

describe('NotificationsController', () => {
  let app: INestApplication;
  let adminToken: string;
  let clientToken: string;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          privateKey, publicKey,
          signOptions: { algorithm: 'RS256', expiresIn: '1h' },
          verifyOptions: { algorithms: ['RS256'] },
        }),
      ],
      controllers: [NotificationsController],
      providers: [
        { provide: NotificationsService, useValue: mockService },
        JwtVerifyGuard, RolesGuard, Reflector,
      ],
    }).compile();

    const jwt = module.get<JwtService>(JwtService);
    const sign = (sub: string, roles: string[]) =>
      jwt.sign({ sub, phone: '+221771234567', roles, jti: randomUUID() });
    adminToken = sign('admin-1', ['admin']);
    clientToken = sign('client-1', ['client']);

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    mockService.bulkPush.mockResolvedValue({ sent: 2, target: 'all_clients', recipients: 2 });
  });

  describe('POST /api/v1/notifications/push/bulk', () => {
    it('admin peut envoyer un push bulk all_clients', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/notifications/push/bulk')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          target: 'all_clients',
          title: 'Promo weekend',
          body: '-30% cette semaine',
        })
        .expect(200);

      expect(res.body.sent).toBe(2);
      expect(res.body.recipients).toBe(2);
      expect(mockService.bulkPush).toHaveBeenCalledWith(
        expect.objectContaining({ target: 'all_clients', title: 'Promo weekend' }),
      );
    });

    it('retourne 403 pour un client (pas admin)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/notifications/push/bulk')
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ target: 'all_clients', title: 'X', body: 'Y' })
        .expect(403);
    });

    it('retourne 401 sans token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/notifications/push/bulk')
        .send({ target: 'all_clients', title: 'X', body: 'Y' })
        .expect(401);
    });

    it('retourne 400 pour un target invalide', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/notifications/push/bulk')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ target: 'invalid_target', title: 'X', body: 'Y' })
        .expect(400);
    });

    it('retourne 400 si title manquant', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/notifications/push/bulk')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ target: 'all_clients', body: 'Y' })
        .expect(400);
    });
  });
});

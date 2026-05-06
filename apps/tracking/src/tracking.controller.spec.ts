import { Test, TestingModule } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { generateKeyPairSync, randomUUID } from 'crypto';
import * as request from 'supertest';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';
import { TrackingGateway } from './gateway/tracking.gateway';
import { KafkaConsumerService } from './services/kafka-consumer.service';
import { JwtVerifyGuard, AllExceptionsFilter } from '@app/common';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const mockGateway = { broadcastOrderStatus: jest.fn() };
const mockKafkaConsumer = { setBroadcastFn: jest.fn() };

describe('TrackingController', () => {
  let app: INestApplication;
  let jwtService: JwtService;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          privateKey, publicKey,
          signOptions: { algorithm: 'RS256', expiresIn: '1h' },
          verifyOptions: { algorithms: ['RS256'] },
        }),
      ],
      controllers: [TrackingController],
      providers: [
        TrackingService,
        JwtVerifyGuard,
        { provide: TrackingGateway, useValue: mockGateway },
        { provide: KafkaConsumerService, useValue: mockKafkaConsumer },
      ],
    }).compile();

    jwtService = module.get<JwtService>(JwtService);
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(() => app.close());

  it('should be defined', () => {
    expect(app).toBeDefined();
  });

  describe('GET /api/v1/tracking/:order_id/share-token', () => {
    it('génère un share token pour une commande', async () => {
      const token = jwtService.sign({
        sub: 'user-001', phone: '+221771234567', roles: ['client'], jti: randomUUID(),
      });

      const res = await request(app.getHttpServer())
        .get('/api/v1/tracking/order-abc/share-token')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body.token).toBeTruthy();
      expect(res.body.expires_in).toBe(3600);
      expect(res.body.tracking_url).toContain('order-abc');
    });

    it('retourne 401 sans JWT', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/tracking/order-abc/share-token')
        .expect(401);
    });
  });
});

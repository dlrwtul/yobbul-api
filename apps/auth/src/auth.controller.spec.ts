import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { generateKeyPairSync, randomUUID } from 'crypto';
import * as request from 'supertest';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService, REDIS_CLIENT } from './services/otp.service';
import { SmsService } from './services/sms.service';
import { TokenService } from './services/token.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { PrismaService } from '@app/prisma';
import { AllExceptionsFilter } from '@app/common';

// ─── RSA keys générées une seule fois pour toute la suite ───────────────────
const { privateKey: privateKeyPem, publicKey: publicKeyPem } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// ─── Mock Redis in-memory ────────────────────────────────────────────────────
const mockStore = new Map<string, string>();

const mockRedis = {
  get: jest.fn((key: string) => Promise.resolve(mockStore.get(key) ?? null)),
  set: jest.fn((key: string, value: string) => {
    mockStore.set(key, value);
    return Promise.resolve('OK');
  }),
  del: jest.fn((...keys: string[]) => {
    let n = 0;
    for (const k of keys) if (mockStore.delete(k)) n++;
    return Promise.resolve(n);
  }),
  incr: jest.fn((key: string) => {
    const cur = parseInt(mockStore.get(key) ?? '0', 10);
    const next = cur + 1;
    mockStore.set(key, String(next));
    return Promise.resolve(next);
  }),
  expire: jest.fn(() => Promise.resolve(1)),
  ttl: jest.fn(() => Promise.resolve(590)),
};

// ─── Mock Prisma ─────────────────────────────────────────────────────────────
const TEST_USER_ID = 'user-test-uuid-001';
const TEST_PHONE = '+221771234567';

const mockUser = {
  id: TEST_USER_ID,
  phone: TEST_PHONE,
  firstName: 'Ibrahima',
  lastName: 'Diallo',
  email: null,
  avatarUrl: null,
  yobbulCredits: { toString: () => '0', valueOf: () => 0 } as unknown as import('@prisma/client').Prisma.Decimal,
  isVerified: false,
  isActive: true,
  roles: ['client'] as import('@prisma/client').UserRole[],
  preferredLang: 'fr',
  createdAt: new Date('2025-01-01'),
  updatedAt: new Date('2025-01-01'),
};

const mockPrisma = {
  user: {
    upsert: jest.fn().mockResolvedValue(mockUser),
    findUnique: jest.fn().mockResolvedValue(mockUser),
    findUniqueOrThrow: jest.fn().mockResolvedValue(mockUser),
  },
};

// ─── Config mock (clés RSA de test) ──────────────────────────────────────────
const mockConfigService = {
  get: jest.fn((key: string, def?: unknown) => {
    const cfg: Record<string, unknown> = {
      JWT_PUBLIC_KEY_BASE64: Buffer.from(publicKeyPem).toString('base64'),
      JWT_EXPIRES_IN: '1h',
      NODE_ENV: 'test',
    };
    return key in cfg ? cfg[key] : def;
  }),
  getOrThrow: jest.fn((key: string) => {
    const cfg: Record<string, unknown> = {
      JWT_PUBLIC_KEY_BASE64: Buffer.from(publicKeyPem).toString('base64'),
    };
    if (!(key in cfg)) throw new Error(`Config key ${key} not found`);
    return cfg[key];
  }),
};

// ─── App factory ─────────────────────────────────────────────────────────────
async function buildApp(): Promise<INestApplication> {
  const module: TestingModule = await Test.createTestingModule({
    imports: [
      PassportModule.register({ defaultStrategy: 'jwt' }),
      JwtModule.register({
        privateKey: privateKeyPem,
        publicKey: publicKeyPem,
        signOptions: { algorithm: 'RS256', expiresIn: '1h' },
      }),
    ],
    controllers: [AuthController],
    providers: [
      AuthService,
      OtpService,
      TokenService,
      { provide: SmsService, useValue: { sendOtp: jest.fn().mockResolvedValue(undefined) } },
      { provide: REDIS_CLIENT, useValue: mockRedis },
      { provide: PrismaService, useValue: mockPrisma },
      {
        provide: JwtStrategy,
        useFactory: () => new JwtStrategy(mockConfigService as never, mockPrisma as never),
      },
    ],
  }).compile();

  const app = module.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return app;
}

// ─── Tests ───────────────────────────────────────────────────────────────────
describe('Auth — Supertest Integration', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mockStore.clear();
    jest.resetAllMocks(); // resetAllMocks vide aussi les queues mockResolvedValueOnce
    // Restore mocks to default resolved values after clearAllMocks
    mockRedis.get.mockImplementation((key: string) => Promise.resolve(mockStore.get(key) ?? null));
    mockRedis.set.mockImplementation((key: string, value: string) => { mockStore.set(key, value); return Promise.resolve('OK'); });
    mockRedis.del.mockImplementation((...keys: string[]) => { let n = 0; for (const k of keys) if (mockStore.delete(k)) n++; return Promise.resolve(n); });
    mockRedis.incr.mockImplementation((key: string) => { const cur = parseInt(mockStore.get(key) ?? '0', 10); const next = cur + 1; mockStore.set(key, String(next)); return Promise.resolve(next); });
    mockRedis.expire.mockResolvedValue(1);
    mockRedis.ttl.mockResolvedValue(590);
    mockPrisma.user.upsert.mockResolvedValue(mockUser);
    mockPrisma.user.findUnique.mockResolvedValue(mockUser);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue(mockUser);
  });

  // ── POST /auth/request-otp ─────────────────────────────────────────────────

  describe('POST /api/v1/auth/request-otp', () => {
    it('retourne 200 et génère un OTP valide (6 chiffres)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({ phone: TEST_PHONE })
        .expect(200);

      expect(res.body.message).toBe('OTP envoyé avec succès');
      const stored = mockStore.get(`otp:${TEST_PHONE}`);
      expect(stored).toMatch(/^\d{6}$/);
    });

    it('retourne 400 pour un numéro invalide', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({ phone: '0771234567' })
        .expect(400);
    });

    it('retourne 400 si le champ phone est absent', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({})
        .expect(400);
    });

    it('retourne 429 après 5 demandes pour le même téléphone', async () => {
      for (let i = 0; i < 5; i++) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/request-otp')
          .send({ phone: TEST_PHONE })
          .expect(200);
      }

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({ phone: TEST_PHONE })
        .expect(429);

      expect(res.body.message).toContain('Trop de demandes');
      expect(res.body).toHaveProperty('retryAfter');
    });

    it('rate limit est par téléphone (numéro différent non bloqué)', async () => {
      // Sature le rate limit pour TEST_PHONE
      for (let i = 0; i < 6; i++) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/request-otp')
          .send({ phone: TEST_PHONE });
      }

      // Autre numéro → non bloqué
      await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({ phone: '+221779999999' })
        .expect(200);
    });
  });

  // ── POST /auth/verify-otp ──────────────────────────────────────────────────

  describe('POST /api/v1/auth/verify-otp', () => {
    it('retourne 200 avec access_token, refresh_token, expires_in et user', async () => {
      // Enregistre un OTP valide dans le mock Redis
      mockStore.set(`otp:${TEST_PHONE}`, '123456');

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '123456' })
        .expect(200);

      expect(res.body).toHaveProperty('access_token');
      expect(res.body).toHaveProperty('refresh_token');
      expect(res.body.expires_in).toBe(3600);
      expect(res.body.user).toMatchObject({
        id: TEST_USER_ID,
        phone: TEST_PHONE,
        first_name: 'Ibrahima',
      });
      // L'OTP doit être supprimé du store après vérification
      expect(mockStore.has(`otp:${TEST_PHONE}`)).toBe(false);
    });

    it('retourne 401 pour un OTP invalide (mauvais code)', async () => {
      mockStore.set(`otp:${TEST_PHONE}`, '123456');

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '999999' })
        .expect(401);

      expect(res.body.message).toContain('invalide');
    });

    it('retourne 401 pour un OTP expiré (clé absente de Redis)', async () => {
      // Aucun OTP stocké → simule l'expiration
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '123456' })
        .expect(401);

      expect(res.body.message).toContain('expiré');
    });

    it('retourne 400 pour un OTP non numérique', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: 'abcdef' })
        .expect(400);
    });

    it('retourne 400 pour un OTP de longueur incorrecte', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '12345' })
        .expect(400);
    });
  });

  // ── POST /auth/refresh ─────────────────────────────────────────────────────

  describe('POST /api/v1/auth/refresh', () => {
    it('retourne 200 avec de nouveaux tokens (rotation)', async () => {
      // Prépare un refresh token valide dans Redis
      const oldRefreshToken = randomUUID();
      mockStore.set(
        `refresh:${oldRefreshToken}`,
        JSON.stringify({ userId: TEST_USER_ID, phone: TEST_PHONE, roles: ['client'] }),
      );

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token: oldRefreshToken })
        .expect(200);

      expect(res.body).toHaveProperty('access_token');
      expect(res.body).toHaveProperty('refresh_token');
      expect(res.body.refresh_token).not.toBe(oldRefreshToken);
      expect(res.body.expires_in).toBe(3600);
      // Ancien token révoqué
      expect(mockStore.has(`refresh:${oldRefreshToken}`)).toBe(false);
    });

    it('retourne 401 pour un refresh token invalide', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token: randomUUID() })
        .expect(401);

      expect(res.body.message).toContain('invalide');
    });

    it('retourne 400 si refresh_token n\'est pas un UUID', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token: 'not-a-uuid' })
        .expect(400);
    });
  });

  // ── POST /auth/logout ──────────────────────────────────────────────────────

  describe('POST /api/v1/auth/logout', () => {
    it('retourne 200 et invalide le refresh token', async () => {
      const refreshToken = randomUUID();
      mockStore.set(
        `refresh:${refreshToken}`,
        JSON.stringify({ userId: TEST_USER_ID, phone: TEST_PHONE, roles: ['client'] }),
      );

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .send({ refresh_token: refreshToken })
        .expect(200);

      expect(res.body.message).toContain('Déconnecté');
      expect(mockStore.has(`refresh:${refreshToken}`)).toBe(false);
    });
  });

  // ── GET /auth/me ───────────────────────────────────────────────────────────

  describe('GET /api/v1/auth/me', () => {
    it('retourne 401 sans token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .expect(401);
    });

    it('retourne 401 avec un token malformé', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer not.a.jwt')
        .expect(401);
    });

    it('retourne 401 avec un token signé avec la mauvaise clé', async () => {
      // Génère un token avec une autre clé privée
      const { privateKey: wrongKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });
      const { JwtService } = await import('@nestjs/jwt');
      const wrongJwt = new JwtService({}).sign(
        { sub: TEST_USER_ID, phone: TEST_PHONE, roles: ['client'] },
        { algorithm: 'RS256', privateKey: wrongKey, expiresIn: '1h' },
      );

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${wrongJwt}`)
        .expect(401);
    });

    it('retourne 200 avec le profil utilisateur pour un JWT valide', async () => {
      // Obtient un token via le flux verify-otp
      mockStore.set(`otp:${TEST_PHONE}`, '654321');
      const verifyRes = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '654321' })
        .expect(200);

      const accessToken: string = verifyRes.body.access_token as string;

      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body).toMatchObject({
        id: TEST_USER_ID,
        phone: TEST_PHONE,
        first_name: 'Ibrahima',
        is_verified: false,
        roles: ['client'],
      });
    });

    it('retourne 401 quand le user est désactivé', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({ ...mockUser, isActive: false });

      mockStore.set(`otp:${TEST_PHONE}`, '111222');
      const verifyRes = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp: '111222' })
        .expect(200);

      // Rétablit le mock pour que findUnique renvoie le user désactivé
      mockPrisma.user.findUnique.mockResolvedValueOnce({ ...mockUser, isActive: false });

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${verifyRes.body.access_token as string}`)
        .expect(401);
    });
  });

  // ── Flux bout en bout ──────────────────────────────────────────────────────

  describe('Flux complet : request-otp → verify-otp → refresh → logout → me', () => {
    it('le cycle complet fonctionne', async () => {
      // 1. Demande OTP
      await request(app.getHttpServer())
        .post('/api/v1/auth/request-otp')
        .send({ phone: TEST_PHONE })
        .expect(200);

      const otp = mockStore.get(`otp:${TEST_PHONE}`)!;
      expect(otp).toMatch(/^\d{6}$/);

      // 2. Vérifie OTP → obtient tokens
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-otp')
        .send({ phone: TEST_PHONE, otp })
        .expect(200);

      const { access_token, refresh_token } = loginRes.body as {
        access_token: string;
        refresh_token: string;
      };

      // 3. Rafraîchit les tokens
      const refreshRes = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token })
        .expect(200);

      const newAccess: string = refreshRes.body.access_token as string;
      const newRefresh: string = refreshRes.body.refresh_token as string;
      expect(newAccess).not.toBe(access_token);
      expect(newRefresh).not.toBe(refresh_token);

      // 4. Accès profil avec nouveau token
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${newAccess}`)
        .expect(200);

      // 5. Logout
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .send({ refresh_token: newRefresh })
        .expect(200);

      // 6. Refresh avec ancien token → 401
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token: newRefresh })
        .expect(401);
    });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { OtpService } from './services/otp.service';
import { SmsService } from './services/sms.service';
import { TokenService } from './services/token.service';
import { PrismaService } from '@app/prisma';

const TEST_PHONE = '+221771234567';
const TEST_USER_ID = 'user-uuid-test';

const mockUser = {
  id: TEST_USER_ID,
  phone: TEST_PHONE,
  firstName: 'Ibrahima',
  lastName: 'Diallo',
  email: null,
  avatarUrl: null,
  yobbulCredits: { toString: () => '0', valueOf: () => 0 },
  isVerified: false,
  isActive: true,
  roles: ['client'],
  preferredLang: 'fr',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockOtpService = {
  checkRateLimit: jest.fn().mockResolvedValue(undefined),
  generateAndStore: jest.fn().mockResolvedValue('123456'),
  verify: jest.fn().mockResolvedValue(undefined),
};

const mockSmsService = {
  sendOtp: jest.fn().mockResolvedValue(undefined),
};

const mockTokenService = {
  generateTokens: jest.fn().mockResolvedValue({
    access_token: 'jwt-access',
    refresh_token: 'uuid-refresh',
    expires_in: 3600,
  }),
  rotateRefreshToken: jest.fn().mockResolvedValue({
    access_token: 'jwt-new-access',
    refresh_token: 'uuid-new-refresh',
    expires_in: 3600,
  }),
  revokeRefreshToken: jest.fn().mockResolvedValue(undefined),
};

const mockPrisma = {
  user: {
    upsert: jest.fn().mockResolvedValue(mockUser),
    findUniqueOrThrow: jest.fn().mockResolvedValue(mockUser),
  },
};

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: OtpService, useValue: mockOtpService },
        { provide: SmsService, useValue: mockSmsService },
        { provide: TokenService, useValue: mockTokenService },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jest.clearAllMocks();
    mockOtpService.checkRateLimit.mockResolvedValue(undefined);
    mockOtpService.generateAndStore.mockResolvedValue('123456');
    mockOtpService.verify.mockResolvedValue(undefined);
    mockSmsService.sendOtp.mockResolvedValue(undefined);
    mockTokenService.generateTokens.mockResolvedValue({ access_token: 'jwt-access', refresh_token: 'uuid-refresh', expires_in: 3600 });
    mockTokenService.rotateRefreshToken.mockResolvedValue({ access_token: 'jwt-new', refresh_token: 'uuid-new', expires_in: 3600 });
    mockTokenService.revokeRefreshToken.mockResolvedValue(undefined);
    mockPrisma.user.upsert.mockResolvedValue(mockUser);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue(mockUser);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ── requestOtp ────────────────────────────────────────────────────────────

  describe('requestOtp()', () => {
    it('appelle checkRateLimit, generateAndStore et sendOtp', async () => {
      const res = await service.requestOtp(TEST_PHONE);
      expect(mockOtpService.checkRateLimit).toHaveBeenCalledWith(TEST_PHONE);
      expect(mockOtpService.generateAndStore).toHaveBeenCalledWith(TEST_PHONE);
      expect(mockSmsService.sendOtp).toHaveBeenCalledWith(TEST_PHONE, '123456');
      expect(res.message).toBe('OTP envoyé avec succès');
    });

    it('propage l\'erreur si le rate limit est dépassé', async () => {
      mockOtpService.checkRateLimit.mockRejectedValueOnce(
        new Error('Too many requests'),
      );
      await expect(service.requestOtp(TEST_PHONE)).rejects.toThrow();
      expect(mockSmsService.sendOtp).not.toHaveBeenCalled();
    });
  });

  // ── verifyOtp ─────────────────────────────────────────────────────────────

  describe('verifyOtp()', () => {
    it('retourne les tokens et le profil user', async () => {
      const res = await service.verifyOtp(TEST_PHONE, '123456');
      expect(mockOtpService.verify).toHaveBeenCalledWith(TEST_PHONE, '123456');
      expect(mockPrisma.user.upsert).toHaveBeenCalled();
      expect(res.access_token).toBe('jwt-access');
      expect(res.user.phone).toBe(TEST_PHONE);
      expect(res.user.first_name).toBe('Ibrahima');
    });

    it('propage 401 si l\'OTP est invalide', async () => {
      mockOtpService.verify.mockRejectedValueOnce(
        new UnauthorizedException('OTP invalide'),
      );
      await expect(service.verifyOtp(TEST_PHONE, '999999')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('mappe correctement les champs snake_case du UserProfile', async () => {
      const res = await service.verifyOtp(TEST_PHONE, '123456');
      expect(res.user).toMatchObject({
        id: TEST_USER_ID,
        phone: TEST_PHONE,
        first_name: 'Ibrahima',
        last_name: 'Diallo',
        email: null,
        avatar_url: null,
        is_verified: false,
        roles: ['client'],
      });
      expect(typeof res.user.yobbul_credits).toBe('number');
    });
  });

  // ── refresh ───────────────────────────────────────────────────────────────

  describe('refresh()', () => {
    it('délègue à tokenService.rotateRefreshToken', async () => {
      const res = await service.refresh('old-token');
      expect(mockTokenService.rotateRefreshToken).toHaveBeenCalledWith('old-token');
      expect(res.access_token).toBe('jwt-new');
    });

    it('propage 401 si le token est invalide', async () => {
      mockTokenService.rotateRefreshToken.mockRejectedValueOnce(
        new UnauthorizedException('Refresh token invalide'),
      );
      await expect(service.refresh('bad-token')).rejects.toThrow(UnauthorizedException);
    });
  });

  // ── logout ────────────────────────────────────────────────────────────────

  describe('logout()', () => {
    it('révoque le refresh token et retourne le message', async () => {
      const res = await service.logout('some-uuid');
      expect(mockTokenService.revokeRefreshToken).toHaveBeenCalledWith('some-uuid');
      expect(res.message).toContain('Déconnecté');
    });
  });

  // ── getProfile ────────────────────────────────────────────────────────────

  describe('getProfile()', () => {
    it('retourne le profil mappé depuis Prisma', async () => {
      const profile = await service.getProfile(TEST_USER_ID);
      expect(mockPrisma.user.findUniqueOrThrow).toHaveBeenCalledWith({
        where: { id: TEST_USER_ID },
      });
      expect(profile.id).toBe(TEST_USER_ID);
      expect(profile.first_name).toBe('Ibrahima');
    });

    it('propage l\'erreur si l\'user n\'existe pas', async () => {
      mockPrisma.user.findUniqueOrThrow.mockRejectedValueOnce(new Error('Not found'));
      await expect(service.getProfile('unknown-id')).rejects.toThrow('Not found');
    });
  });
});

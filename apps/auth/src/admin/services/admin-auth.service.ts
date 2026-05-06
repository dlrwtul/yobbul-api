import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  Logger,
  Inject,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { randomUUID, randomBytes } from 'crypto';
import type Redis from 'ioredis';
import { PrismaService } from '@app/prisma';
import { AdminTotpService } from './admin-totp.service';
import { AdminEmailService } from './admin-email.service';
import { ADMIN_REDIS_CLIENT } from '../admin-auth.module';
import type { AdminUser } from '@prisma/client';

const LOCK_THRESHOLD = 5;
const LOCK_MINUTES = 15;
const PRETOTP_TTL_SECONDS = 300;       // 5 min to complete TOTP step
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface AdminJwtPayload {
  sub: string;
  email: string;
  roles: string[];
  jti: string;
}

@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly totp: AdminTotpService,
    private readonly email: AdminEmailService,
    @Inject(ADMIN_REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  // ── Login step 1 (email + password) ──────────────────────────────────────

  async login(
    emailInput: string,
    password: string,
  ): Promise<{ preToken: string; needsTotpSetup: boolean; name: string; email: string; role: string; id: string }> {
    const admin = await this.prisma.adminUser.findUnique({ where: { email: emailInput.toLowerCase() } });

    if (!admin || !admin.isActive) {
      throw new UnauthorizedException({ code: 'invalid_credentials' });
    }

    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      throw new UnauthorizedException({ code: 'account_locked' });
    }

    if (!admin.passwordHash) {
      throw new UnauthorizedException({ code: 'password_not_set' });
    }

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      await this.recordFailedLogin(admin);
      throw new UnauthorizedException({ code: 'invalid_credentials' });
    }

    // Reset failed login counter on success
    if (admin.failedLogins > 0) {
      await this.prisma.adminUser.update({
        where: { id: admin.id },
        data: { failedLogins: 0, lockedUntil: null },
      });
    }

    const preToken = randomUUID();
    await this.redis.set(
      `admin_pretotp:${preToken}`,
      JSON.stringify({ adminId: admin.id }),
      'EX',
      PRETOTP_TTL_SECONDS,
    );

    return {
      preToken,
      needsTotpSetup: !admin.totpEnabled,
      name: admin.name,
      email: admin.email,
      role: admin.role,
      id: admin.id,
    };
  }

  // ── Login step 2 (TOTP verify) ────────────────────────────────────────────

  async verifyTotp(
    preToken: string,
    code: string,
  ): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
    const raw = await this.redis.get(`admin_pretotp:${preToken}`);
    if (!raw) throw new UnauthorizedException({ code: 'session_expired' });

    const { adminId } = JSON.parse(raw) as { adminId: string };
    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
    if (!admin || !admin.totpEnabled || !admin.totpSecret) {
      throw new UnauthorizedException({ code: 'totp_not_configured' });
    }

    const isRecovery = this.totp.isBackupCode(code, admin.totpBackupCodes);
    if (!isRecovery.valid && !this.totp.verify(code, admin.totpSecret)) {
      throw new UnauthorizedException({ code: 'invalid_totp' });
    }

    if (isRecovery.valid) {
      await this.prisma.adminUser.update({
        where: { id: adminId },
        data: { totpBackupCodes: isRecovery.remaining },
      });
    }

    await this.redis.del(`admin_pretotp:${preToken}`);
    await this.prisma.adminUser.update({ where: { id: adminId }, data: { lastLoginAt: new Date() } });

    return this.issueTokens(admin);
  }

  // ── TOTP setup ────────────────────────────────────────────────────────────

  async getTotpSetupData(preToken: string): Promise<{ secret: string; otpauthUri: string }> {
    const adminId = await this.resolvePreToken(preToken);
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: adminId } });
    const secret = admin.totpSecret ?? this.totp.generateSecret();

    if (!admin.totpSecret) {
      await this.prisma.adminUser.update({ where: { id: adminId }, data: { totpSecret: secret } });
    }

    return { secret, otpauthUri: this.totp.generateUri(admin.email, secret) };
  }

  async confirmTotpSetup(
    preToken: string,
    code1: string,
    code2: string,
  ): Promise<{ recoveryCodes: string[]; accessToken: string; refreshToken: string; expiresIn: number }> {
    const adminId = await this.resolvePreToken(preToken);
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: adminId } });

    if (!admin.totpSecret) throw new BadRequestException('TOTP secret not initialized');
    if (!this.totp.verify(code1, admin.totpSecret)) throw new BadRequestException({ code: 'invalid_totp' });
    if (!this.totp.verify(code2, admin.totpSecret)) throw new BadRequestException({ code: 'invalid_totp' });

    const recoveryCodes = this.totp.generateBackupCodes();
    await this.prisma.adminUser.update({
      where: { id: adminId },
      data: { totpEnabled: true, totpBackupCodes: recoveryCodes, lastLoginAt: new Date() },
    });

    await this.redis.del(`admin_pretotp:${preToken}`);
    const tokens = await this.issueTokens(admin);
    return { recoveryCodes, ...tokens };
  }

  // ── Resolve preToken to adminId ───────────────────────────────────────────

  private async resolvePreToken(preToken: string): Promise<string> {
    const raw = await this.redis.get(`admin_pretotp:${preToken}`);
    if (!raw) throw new UnauthorizedException({ code: 'session_expired' });
    return (JSON.parse(raw) as { adminId: string }).adminId;
  }

  // ── Token refresh ─────────────────────────────────────────────────────────

  async refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
    const raw = await this.redis.get(`admin_refresh:${refreshToken}`);
    if (!raw) throw new UnauthorizedException({ code: 'session_expired' });

    const { adminId } = JSON.parse(raw) as { adminId: string };
    await this.redis.del(`admin_refresh:${refreshToken}`);

    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
    if (!admin || !admin.isActive) throw new UnauthorizedException({ code: 'account_disabled' });

    return this.issueTokens(admin);
  }

  // ── Logout ────────────────────────────────────────────────────────────────

  async logout(refreshToken: string): Promise<void> {
    await this.redis.del(`admin_refresh:${refreshToken}`);
  }

  // ── Forgot password ───────────────────────────────────────────────────────

  async forgotPassword(emailInput: string, adminPanelUrl: string): Promise<void> {
    const admin = await this.prisma.adminUser.findUnique({ where: { email: emailInput.toLowerCase() } });
    // Always resolve without error (prevent email enumeration)
    if (!admin || !admin.isActive) return;

    await this.prisma.adminToken.deleteMany({
      where: { adminId: admin.id, type: 'reset_password' },
    });

    const token = randomBytes(32).toString('hex');
    await this.prisma.adminToken.create({
      data: {
        adminId: admin.id,
        token,
        type: 'reset_password',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      },
    });

    const resetUrl = `${adminPanelUrl}/auth/reset-password?token=${token}`;
    await this.email.sendPasswordReset({ to: admin.email, name: admin.name, resetUrl });
  }

  // ── Set / Reset password ──────────────────────────────────────────────────

  async setPassword(
    tokenStr: string,
    password: string,
    ipAddress: string,
    type: 'set_password' | 'reset_password' = 'set_password',
  ): Promise<void> {
    const record = await this.prisma.adminToken.findUnique({ where: { token: tokenStr } });

    if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException({ code: 'invalid_or_expired_token' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await this.prisma.$transaction([
      this.prisma.adminUser.update({
        where: { id: record.adminId },
        data: { passwordHash, passwordSetAt: new Date(), failedLogins: 0, lockedUntil: null },
      }),
      this.prisma.adminToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: record.adminId } });
    await this.email.sendPasswordChanged({ to: admin.email, name: admin.name, ipAddress });
  }

  // ── Admin creation (used by seed / super-admin management) ────────────────

  async createAdmin(
    data: { email: string; name: string; role: 'super_admin' | 'admin' | string },
    adminPanelUrl: string,
  ): Promise<AdminUser> {
    const admin = await this.prisma.adminUser.upsert({
      where: { email: data.email.toLowerCase() },
      update: {},
      create: { email: data.email.toLowerCase(), name: data.name, role: data.role as any },
    });

    await this.prisma.adminToken.deleteMany({
      where: { adminId: admin.id, type: 'set_password' },
    });

    const token = randomBytes(32).toString('hex');
    await this.prisma.adminToken.create({
      data: {
        adminId: admin.id,
        token,
        type: 'set_password',
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000), // 72 hours
      },
    });

    const setPasswordUrl = `${adminPanelUrl}/auth/set-password?token=${token}`;
    await this.email.sendInvitation({ to: admin.email, name: admin.name, setPasswordUrl });

    this.logger.log(`Admin created: ${admin.email} (${admin.role}) — invite sent`);
    return admin;
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async issueTokens(admin: AdminUser): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
    const payload: AdminJwtPayload = {
      sub: admin.id,
      email: admin.email,
      roles: [admin.role],
      jti: randomUUID(),
    };
    const accessToken = this.jwt.sign(payload);

    const refreshToken = randomUUID();
    await this.redis.set(
      `admin_refresh:${refreshToken}`,
      JSON.stringify({ adminId: admin.id }),
      'EX',
      REFRESH_TTL_SECONDS,
    );

    return { accessToken, refreshToken, expiresIn: 3600 };
  }

  private async recordFailedLogin(admin: AdminUser): Promise<void> {
    const failedLogins = admin.failedLogins + 1;
    const lockedUntil =
      failedLogins >= LOCK_THRESHOLD
        ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
        : undefined;

    await this.prisma.adminUser.update({
      where: { id: admin.id },
      data: { failedLogins, ...(lockedUntil ? { lockedUntil } : {}) },
    });
  }
}

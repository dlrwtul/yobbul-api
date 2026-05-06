import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { PrismaService } from '@app/prisma';
import { OtpService } from './services/otp.service';
import { SmsService } from './services/sms.service';
import { TokenService, AuthTokens } from './services/token.service';

export interface UserProfile {
  id: string;
  phone: string;
  first_name: string;
  last_name: string;
  email: string | null;
  avatar_url: string | null;
  yobbul_credits: number;
  is_verified: boolean;
  roles: string[];
  created_at: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly sms: SmsService,
    private readonly token: TokenService,
  ) {}

  async requestOtp(phone: string): Promise<{ message: string }> {
    await this.otp.checkRateLimit(phone);
    const code = await this.otp.generateAndStore(phone);
    await this.sms.sendOtp(phone, code);
    return { message: 'OTP envoyé avec succès' };
  }

  async verifyOtp(
    phone: string,
    otpCode: string,
  ): Promise<AuthTokens & { user: UserProfile }> {
    await this.otp.verify(phone, otpCode);

    const user = await this.prisma.user.upsert({
      where: { phone },
      create: {
        phone,
        firstName: '',
        lastName: '',
        isVerified: false,
        roles: ['client'],
      },
      update: {},
    });

    const tokens = await this.token.generateTokens(user.id, user.phone, user.roles);
    return { ...tokens, user: this.mapUser(user) };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    return this.token.rotateRefreshToken(refreshToken);
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    await this.token.revokeRefreshToken(refreshToken);
    return { message: 'Déconnecté avec succès' };
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return this.mapUser(user);
  }

  private mapUser(user: User): UserProfile {
    return {
      id: user.id,
      phone: user.phone,
      first_name: user.firstName,
      last_name: user.lastName,
      email: user.email,
      avatar_url: user.avatarUrl,
      yobbul_credits: Number(user.yobbulCredits),
      is_verified: user.isVerified,
      roles: user.roles,
      created_at: user.createdAt,
    };
  }
}

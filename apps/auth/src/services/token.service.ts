import { Injectable, Inject, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import type { JwtPayload } from '@app/common';
import { REDIS_CLIENT } from './otp.service';

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

interface RefreshTokenData {
  userId: string;
  phone: string;
  roles: string[];
}

@Injectable()
export class TokenService {
  private readonly REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 jours

  constructor(
    private readonly jwt: JwtService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async generateTokens(userId: string, phone: string, roles: string[]): Promise<AuthTokens> {
    const payload: JwtPayload = { sub: userId, phone, roles, jti: randomUUID() };
    const access_token = this.jwt.sign(payload);

    const refresh_token = randomUUID();
    await this.storeRefreshToken(refresh_token, { userId, phone, roles });

    return { access_token, refresh_token, expires_in: 3600 };
  }

  async rotateRefreshToken(token: string): Promise<AuthTokens> {
    const data = await this.getRefreshTokenData(token);
    if (!data) {
      throw new UnauthorizedException('Refresh token invalide ou expiré');
    }

    await this.redis.del(this.refreshKey(token));

    const newRefreshToken = randomUUID();
    await this.storeRefreshToken(newRefreshToken, data);

    const payload: JwtPayload = { sub: data.userId, phone: data.phone, roles: data.roles, jti: randomUUID() };
    const access_token = this.jwt.sign(payload);

    return { access_token, refresh_token: newRefreshToken, expires_in: 3600 };
  }

  async revokeRefreshToken(token: string): Promise<void> {
    await this.redis.del(this.refreshKey(token));
  }

  private async storeRefreshToken(token: string, data: RefreshTokenData): Promise<void> {
    await this.redis.set(
      this.refreshKey(token),
      JSON.stringify(data),
      'EX',
      this.REFRESH_TTL_SECONDS,
    );
  }

  private async getRefreshTokenData(token: string): Promise<RefreshTokenData | null> {
    const raw = await this.redis.get(this.refreshKey(token));
    if (!raw) return null;
    return JSON.parse(raw) as RefreshTokenData;
  }

  private refreshKey(token: string): string {
    return `refresh:${token}`;
  }
}

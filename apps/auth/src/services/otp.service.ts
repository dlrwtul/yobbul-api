import { Injectable, Inject, HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { randomInt } from 'crypto';
import type Redis from 'ioredis';

export const REDIS_CLIENT = 'REDIS_CLIENT';

@Injectable()
export class OtpService {
  private readonly OTP_TTL_SECONDS = 300;        // 5 min
  private readonly RATE_TTL_SECONDS = 600;        // 10 min
  private readonly RATE_LIMIT_MAX = 5;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async checkRateLimit(phone: string): Promise<void> {
    const key = `otp:ratelimit:${phone}`;
    const count = await this.redis.incr(key);

    if (count === 1) {
      await this.redis.expire(key, this.RATE_TTL_SECONDS);
    }

    if (count > this.RATE_LIMIT_MAX) {
      const ttl = await this.redis.ttl(key);
      throw new HttpException(
        {
          message: 'Trop de demandes OTP. Réessayez dans 10 minutes.',
          retryAfter: ttl,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async generateAndStore(phone: string): Promise<string> {
    const code = String(randomInt(100000, 999999)).padStart(6, '0');
    await this.redis.set(`otp:${phone}`, code, 'EX', this.OTP_TTL_SECONDS);
    return code;
  }

  async verify(phone: string, code: string): Promise<void> {
    const stored = await this.redis.get(`otp:${phone}`);

    if (stored === null) {
      throw new UnauthorizedException('OTP expiré ou non demandé');
    }

    if (stored !== code) {
      throw new UnauthorizedException('OTP invalide');
    }

    await this.redis.del(`otp:${phone}`);
  }
}

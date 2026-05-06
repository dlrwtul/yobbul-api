import { Injectable, Inject, Logger } from '@nestjs/common';
import type Redis from 'ioredis';

export const REDIS_CLIENT = 'REDIS_CLIENT';
const FCM_TOKEN_TTL = 60 * 60 * 24 * 30; // 30 days

@Injectable()
export class FcmTokenService {
  private readonly logger = new Logger(FcmTokenService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async register(userId: string, token: string): Promise<void> {
    await this.redis.set(`fcm:token:${userId}`, token, 'EX', FCM_TOKEN_TTL);
    this.logger.debug(`FCM token registered for user ${userId}`);
  }

  async getToken(userId: string): Promise<string | null> {
    return this.redis.get(`fcm:token:${userId}`);
  }

  async getTokens(userIds: string[]): Promise<Array<{ userId: string; token: string }>> {
    const results: Array<{ userId: string; token: string }> = [];
    await Promise.all(
      userIds.map(async (userId) => {
        const token = await this.redis.get(`fcm:token:${userId}`);
        if (token) results.push({ userId, token });
      }),
    );
    return results;
  }
}

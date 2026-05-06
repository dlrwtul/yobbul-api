import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { PrismaModule } from '@app/prisma';
export const ADMIN_REDIS_CLIENT = 'ADMIN_REDIS_CLIENT';

import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './services/admin-auth.service';
import { AdminEmailService } from './services/admin-email.service';
import { AdminTotpService } from './services/admin-totp.service';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        privateKey: Buffer.from(
          config.get<string>('JWT_PRIVATE_KEY_BASE64', ''),
          'base64',
        ).toString('utf-8'),
        publicKey: Buffer.from(
          config.get<string>('JWT_PUBLIC_KEY_BASE64', ''),
          'base64',
        ).toString('utf-8'),
        signOptions: { algorithm: 'RS256', expiresIn: '1h' },
      }),
    }),
  ],
  controllers: [AdminAuthController],
  providers: [
    AdminAuthService,
    AdminEmailService,
    AdminTotpService,
    {
      provide: ADMIN_REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis => {
        const password = config.get<string>('REDIS_PASSWORD');
        return new Redis({
          host: config.get<string>('REDIS_HOST', 'localhost'),
          port: config.get<number>('REDIS_PORT', 6379),
          ...(password ? { password } : {}),
        });
      },
    },
  ],
  exports: [AdminAuthService],
})
export class AdminAuthModule {}

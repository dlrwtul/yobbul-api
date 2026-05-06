import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import Redis from 'ioredis';

import { PrismaModule } from '@app/prisma';
import { HealthModule } from '@app/common';
import { AuthController } from './auth.controller';
import { AdminAuthModule } from './admin/admin-auth.module';
import { AdminApiModule } from './admin/api/admin-api.module';
import { AuthService } from './auth.service';
import { OtpService, REDIS_CLIENT } from './services/otp.service';
import { SmsService } from './services/sms.service';
import { TokenService } from './services/token.service';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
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
        signOptions: {
          algorithm: 'RS256',
          expiresIn: config.get<string>('JWT_EXPIRES_IN', '1h'),
        },
      }),
    }),
    PrismaModule,
    AdminAuthModule,
    AdminApiModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    SmsService,
    TokenService,
    JwtStrategy,
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis => {
        const password = config.get<string>('REDIS_PASSWORD');
        return new Redis({
          host: config.get<string>('REDIS_HOST', 'localhost'),
          port: config.get<number>('REDIS_PORT', 6379),
          ...(password ? { password } : {}),
          enableOfflineQueue: false,
        });
      },
    },
  ],
})
export class AuthModule {}

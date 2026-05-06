import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import Redis from 'ioredis';

import { PrismaModule } from '@app/prisma';
import { HealthModule, JwtVerifyModule } from '@app/common';

import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import {
  PushChannel,
  FIREBASE_MESSAGING,
  createFirebaseMessaging,
} from './channels/push.channel';
import { SmsChannel } from './channels/sms.channel';
import { EmailChannel } from './channels/email.channel';
import { FcmTokenService, REDIS_CLIENT } from './services/fcm-token.service';
import { NotificationLogService } from './services/notification-log.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    JwtVerifyModule,
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    SmsChannel,
    EmailChannel,
    FcmTokenService,
    NotificationLogService,
    KafkaConsumerService,
    Reflector,
    {
      provide: FIREBASE_MESSAGING,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => createFirebaseMessaging(config),
    },
    {
      provide: PushChannel,
      inject: [ConfigService, FIREBASE_MESSAGING],
      useFactory: (config: ConfigService, messaging: ReturnType<typeof createFirebaseMessaging>) =>
        new PushChannel(config, messaging),
    },
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis => {
        const password = config.get<string>('REDIS_PASSWORD');
        return new Redis({
          host: config.get<string>('REDIS_HOST', 'localhost'),
          port: config.get<number>('REDIS_PORT', 6379),
          ...(password ? { password } : {}),
          lazyConnect: true,
        });
      },
    },
  ],
})
export class NotificationsModule {}

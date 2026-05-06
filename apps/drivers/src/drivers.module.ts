import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import Redis from 'ioredis';

import { PrismaModule } from '@app/prisma';
import { JwtVerifyModule, HealthModule } from '@app/common';

import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { S3UploadService } from './services/s3-upload.service';
import { DispatchService, REDIS_CLIENT } from './services/dispatch.service';
import { KafkaService } from './services/kafka.service';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    JwtVerifyModule,
  ],
  controllers: [DriversController],
  providers: [
    DriversService,
    S3UploadService,
    DispatchService,
    KafkaService,
    Reflector,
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
export class DriversModule {}
 {}

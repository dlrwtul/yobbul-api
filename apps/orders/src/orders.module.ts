import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Reflector } from '@nestjs/core';

import { PrismaModule } from '@app/prisma';
import { HealthModule, JwtVerifyModule } from '@app/common';

import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AiPricingService } from './services/ai-pricing.service';
import { S3UploadService } from './services/s3-upload.service';
import { KafkaProducerService } from './services/kafka-producer.service';
import { OrderCodeService } from './services/order-code.service';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    JwtVerifyModule,
  ],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    AiPricingService,
    S3UploadService,
    KafkaProducerService,
    OrderCodeService,
    Reflector,
  ],
})
export class OrdersModule {}

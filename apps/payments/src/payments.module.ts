import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule, JwtVerifyModule } from '@app/common';
import { PrismaModule } from '@app/prisma';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { KafkaProducerService } from './services/kafka-producer.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    JwtVerifyModule,
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    KafkaProducerService,
    KafkaConsumerService,
  ],
})
export class PaymentsModule {}

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import { KAFKA_TOPICS } from '@app/events';
import { KafkaProducerService } from './services/kafka-producer.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';
import { WaveWebhookDto } from './dto/wave-webhook.dto';
import { CinetPayWebhookDto } from './dto/cinetpay-webhook.dto';
import { PaymentTransactionStatus, PaymentStatus } from '@prisma/client';

@Injectable()
export class PaymentsService implements OnModuleInit {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly kafkaProducer: KafkaProducerService,
    private readonly kafkaConsumer: KafkaConsumerService,
  ) {}

  onModuleInit() {
    this.kafkaConsumer.setHandler(async (topic, payload) => {
      if (topic === KAFKA_TOPICS.ORDER_DELIVERED) {
        await this.handleOrderDelivered(payload);
      }
    });
  }

  async handleWaveWebhook(dto: WaveWebhookDto, signature: string) {
    this.logger.log(`Received Wave webhook: ${dto.id} (type: ${dto.type})`);
    
    // In production, verify the signature here
    
    if (dto.type === 'checkout.session.completed') {
      const externalRef = dto.id;
      const orderId = dto.data.client_reference_id; // Assume this is how we pass orderId

      if (orderId) {
        await this.completePayment(orderId, externalRef, dto);
      }
    }

    return { received: true };
  }

  async handleCinetPayWebhook(dto: CinetPayWebhookDto) {
    this.logger.log(`Received CinetPay webhook: ${dto.cpm_trans_id} (status: ${dto.cpm_trans_status})`);

    if (dto.cpm_result === '00' && dto.cpm_trans_status === 'ACCEPTED') {
      const orderId = dto.cpm_trans_id;
      await this.completePayment(orderId, dto.cpm_trans_id, dto);
    }

    return { received: true };
  }

  private async completePayment(orderId: string, externalRef: string, webhookData: any) {
    try {
      await this.prisma.$transaction(async (tx) => {
        // Update Payment record
        await tx.payment.updateMany({
          where: { orderId },
          data: {
            status: PaymentTransactionStatus.completed,
            externalRef,
            webhookData,
          },
        });

        // Update Order record
        await tx.order.update({
          where: { id: orderId },
          data: {
            paymentStatus: PaymentStatus.paid,
          },
        });
      });

      this.logger.log(`Payment completed for order ${orderId}`);

      // Emit Kafka event
      await this.kafkaProducer.publish(KAFKA_TOPICS.PAYMENT_COMPLETED, orderId, {
        orderId,
        externalRef,
      });
    } catch (err) {
      this.logger.error(`Failed to complete payment for order ${orderId}`, (err as Error).message);
      
      await this.kafkaProducer.publish(KAFKA_TOPICS.PAYMENT_FAILED, orderId, {
        orderId,
        reason: (err as Error).message,
      });
    }
  }

  private async handleOrderDelivered(payload: any) {
    const { orderId } = payload;
    this.logger.log(`Calculating earnings for delivered order ${orderId}`);

    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: { driver: true },
      });

      if (!order || !order.driverId || !order.driver) {
        this.logger.warn(`Cannot calculate earnings: order ${orderId} has no driver`);
        return;
      }

      const grossAmount = order.finalPrice;
      const commissionRate = order.driver.commissionRate || 20; // Default 20%
      const commission = grossAmount.mul(commissionRate).div(100);
      const netAmount = grossAmount.minus(commission);

      await this.prisma.driverEarning.upsert({
        where: { orderId },
        update: {
          grossAmount,
          commission,
          netAmount,
        },
        create: {
          orderId,
          driverId: order.driverId,
          grossAmount,
          commission,
          netAmount,
        },
      });

      this.logger.log(`Earnings calculated for driver ${order.driverId}: ${netAmount} FCFA`);
    } catch (err) {
      this.logger.error(`Failed to calculate earnings for order ${orderId}`, (err as Error).message);
    }
  }

  async getDriverEarnings(driverId: string) {
    const earnings = await this.prisma.driverEarning.findMany({
      where: { driverId },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });

    const totalNet = earnings.reduce((sum, e) => sum + Number(e.netAmount), 0);
    const unpaidNet = earnings
      .filter((e) => !e.isPaid)
      .reduce((sum, e) => sum + Number(e.netAmount), 0);

    return {
      driverId,
      totalEarnings: totalNet,
      unpaidEarnings: unpaidNet,
      history: earnings,
    };
  }

  health(): { status: string; service: string } {
    return { status: 'ok', service: 'payments-service' };
  }
}

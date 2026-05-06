import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Consumer, logLevel } from 'kafkajs';
import { KAFKA_TOPICS } from '@app/events';

const STATUS_MESSAGES: Record<string, string> = {
  [KAFKA_TOPICS.ORDER_ASSIGNED]: 'Livreur assigné, en route vers vous',
  [KAFKA_TOPICS.ORDER_COLLECTED]: 'Colis collecté, livraison en cours',
  [KAFKA_TOPICS.ORDER_DELIVERED]: 'Livraison confirmée',
};

const TOPIC_TO_STATUS: Record<string, string> = {
  [KAFKA_TOPICS.ORDER_ASSIGNED]: 'assigned',
  [KAFKA_TOPICS.ORDER_COLLECTED]: 'delivering',
  [KAFKA_TOPICS.ORDER_DELIVERED]: 'delivered',
};

@Injectable()
export class KafkaConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaConsumerService.name);
  private consumer: Consumer | null = null;
  private connected = false;
  private readonly isTest: boolean;

  private broadcastFn: ((orderId: string, status: string, msg: string) => void) | null = null;

  constructor(private readonly config: ConfigService) {
    this.isTest = config.get<string>('NODE_ENV') === 'test';
  }

  setBroadcastFn(fn: (orderId: string, status: string, msg: string) => void): void {
    this.broadcastFn = fn;
  }

  async onModuleInit(): Promise<void> {
    if (this.isTest) return;

    try {
      const brokers = this.config.get<string>('KAFKA_BROKERS', 'localhost:9092').split(',');
      const groupId = this.config.get<string>('KAFKA_GROUP_ID', 'yobbul-tracking');
      const clientId = this.config.get<string>('KAFKA_CLIENT_ID', 'yobbul-tracking');

      const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN });
      this.consumer = kafka.consumer({ groupId });

      await this.consumer.connect();
      this.connected = true;

      await this.consumer.subscribe({
        topics: [
          KAFKA_TOPICS.ORDER_ASSIGNED,
          KAFKA_TOPICS.ORDER_COLLECTED,
          KAFKA_TOPICS.ORDER_DELIVERED,
        ],
        fromBeginning: false,
      });

      await this.consumer.run({
        eachMessage: async ({ topic, message }) => {
          if (!message.value) return;
          try {
            const payload = JSON.parse(message.value.toString()) as { orderId?: string };
            const orderId = payload.orderId;
            if (!orderId) return;

            const status = TOPIC_TO_STATUS[topic] ?? 'unknown';
            const msg = STATUS_MESSAGES[topic] ?? 'Mise à jour du statut';
            this.broadcastFn?.(orderId, status, msg);
          } catch (err) {
            this.logger.error(`Kafka message parse error on ${topic}`, err);
          }
        },
      });

      this.logger.log('Kafka consumer connected and listening');
    } catch (err) {
      this.logger.warn('Kafka consumer unavailable', (err as Error).message);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.consumer && this.connected) {
      await this.consumer.disconnect();
    }
  }
}

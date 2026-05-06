import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Consumer, logLevel } from 'kafkajs';
import { KAFKA_TOPICS } from '@app/events';

type EventHandler = (topic: string, payload: unknown) => Promise<void>;

@Injectable()
export class KafkaConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaConsumerService.name);
  private consumer: Consumer | null = null;
  private connected = false;
  private readonly isTest: boolean;
  private handler: EventHandler | null = null;

  constructor(private readonly config: ConfigService) {
    this.isTest = config.get<string>('NODE_ENV') === 'test';
  }

  setHandler(fn: EventHandler): void {
    this.handler = fn;
  }

  async onModuleInit(): Promise<void> {
    if (this.isTest) return;
    try {
      const brokers = this.config.get<string>('KAFKA_BROKERS', 'localhost:9092').split(',');
      const clientId = this.config.get<string>('KAFKA_CLIENT_ID', 'yobbul-payments-consumer');
      const groupId = this.config.get<string>('KAFKA_GROUP_ID', 'yobbul-payments');

      const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN });
      this.consumer = kafka.consumer({ groupId });
      await this.consumer.connect();
      this.connected = true;

      await this.consumer.subscribe({
        topics: [
          KAFKA_TOPICS.ORDER_DELIVERED,
        ],
        fromBeginning: false,
      });

      await this.consumer.run({
        eachMessage: async ({ topic, message }) => {
          if (!message.value || !this.handler) return;
          try {
            const payload = JSON.parse(message.value.toString()) as unknown;
            await this.handler(topic, payload);
          } catch (err) {
            this.logger.error(`Error processing ${topic}`, (err as Error).message);
          }
        },
      });

      this.logger.log('Kafka consumer ready (payments)');
    } catch (err) {
      this.logger.warn('Kafka unavailable for payments', (err as Error).message);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.consumer && this.connected) {
      await this.consumer.disconnect();
    }
  }
}

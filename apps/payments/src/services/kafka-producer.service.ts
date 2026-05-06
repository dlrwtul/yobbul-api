import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Producer, logLevel } from 'kafkajs';

@Injectable()
export class KafkaProducerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaProducerService.name);
  private producer: Producer | null = null;
  private connected = false;
  private readonly isTest: boolean;

  constructor(private readonly config: ConfigService) {
    this.isTest = config.get<string>('NODE_ENV') === 'test';
  }

  async onModuleInit(): Promise<void> {
    if (this.isTest) return;
    try {
      const brokers = this.config.get<string>('KAFKA_BROKERS', 'localhost:9092').split(',');
      const clientId = this.config.get<string>('KAFKA_CLIENT_ID', 'yobbul-payments-producer');
      const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN });
      this.producer = kafka.producer();
      await this.producer.connect();
      this.connected = true;
      this.logger.log('Kafka producer connected');
    } catch (err) {
      this.logger.warn('Kafka unavailable, events will be logged only', (err as Error).message);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.producer && this.connected) {
      await this.producer.disconnect();
    }
  }

  async publish(topic: string, key: string, payload: object): Promise<void> {
    if (!this.connected || !this.producer) {
      this.logger.debug(`[Kafka skip] ${topic} key=${key}: ${JSON.stringify(payload)}`);
      return;
    }
    try {
      await this.producer.send({
        topic,
        messages: [{ key, value: JSON.stringify(payload) }],
      });
    } catch (err) {
      this.logger.error(`Kafka publish failed on ${topic}`, (err as Error).message);
    }
  }
}

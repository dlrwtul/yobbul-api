import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Producer, Consumer, logLevel } from 'kafkajs';
import { KAFKA_TOPICS } from '@app/events';
import { DispatchService } from './dispatch.service';

@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);
  private producer: Producer | null = null;
  private consumer: Consumer | null = null;
  private connected = false;
  private readonly isTest: boolean;

  constructor(
    private readonly config: ConfigService,
    private readonly dispatch: DispatchService,
  ) {
    this.isTest = config.get<string>('NODE_ENV') === 'test';
  }

  async onModuleInit(): Promise<void> {
    if (this.isTest) return;
    try {
      const brokers = this.config.get<string>('KAFKA_BROKERS', 'localhost:9092').split(',');
      const clientId = this.config.get<string>('KAFKA_CLIENT_ID', 'yobbul-drivers');
      const groupId = this.config.get<string>('KAFKA_GROUP_ID', 'yobbul-drivers');
      const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN });

      this.producer = kafka.producer();
      this.consumer = kafka.consumer({ groupId });

      await Promise.all([this.producer.connect(), this.consumer.connect()]);
      this.connected = true;

      await this.consumer.subscribe({
        topics: [KAFKA_TOPICS.ORDER_CREATED],
        fromBeginning: false,
      });

      await this.consumer.run({
        eachMessage: async ({ topic, message }) => {
          if (topic === KAFKA_TOPICS.ORDER_CREATED && message.value) {
            const payload = JSON.parse(message.value.toString()) as {
              orderId: string; clientId: string; pickupLat: number; pickupLng: number; finalPrice: number;
            };
            void this.dispatch.dispatchOrder(payload, this.publish.bind(this));
          }
        },
      });

      this.logger.log('Kafka producer + consumer connected');
    } catch (err) {
      this.logger.warn('Kafka unavailable', (err as Error).message);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.connected) return;
    await Promise.allSettled([
      this.producer?.disconnect(),
      this.consumer?.disconnect(),
    ]);
  }

  async publish(topic: string, key: string, payload: object): Promise<void> {
    if (!this.connected || !this.producer) {
      this.logger.debug(`[Kafka skip] ${topic}: ${JSON.stringify(payload)}`);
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

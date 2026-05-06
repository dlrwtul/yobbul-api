import { KafkaProducerService } from './kafka-producer.service';
import { ConfigService } from '@nestjs/config';

// Mock kafkajs entirely to avoid real network connections
jest.mock('kafkajs', () => ({
  Kafka: jest.fn().mockImplementation(() => ({
    producer: jest.fn().mockReturnValue({
      connect: jest.fn().mockRejectedValue(new Error('Kafka not available')),
      disconnect: jest.fn().mockResolvedValue(undefined),
      send: jest.fn().mockResolvedValue(undefined),
    }),
  })),
  logLevel: { WARN: 1 },
}));

const makeConfig = (nodeEnv: string) =>
  ({
    get: jest.fn((key: string, def?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: nodeEnv,
        KAFKA_BROKERS: 'localhost:9092',
        KAFKA_CLIENT_ID: 'yobbul-test',
      };
      return key in cfg ? cfg[key] : def;
    }),
  }) as unknown as ConfigService;

describe('KafkaProducerService', () => {
  afterEach(() => jest.clearAllMocks());

  it('ne se connecte pas en mode test', async () => {
    const svc = new KafkaProducerService(makeConfig('test'));
    await svc.onModuleInit();
    await expect(svc.publish('order.created', 'key', { test: 1 })).resolves.toBeUndefined();
  });

  it('publish() ne lève pas d\'erreur si non connecté', async () => {
    const svc = new KafkaProducerService(makeConfig('test'));
    await svc.onModuleInit();
    await expect(svc.publish('order.created', 'id-1', { data: 'test' })).resolves.toBeUndefined();
  });

  it('onModuleDestroy() sans connexion ne lève pas d\'erreur', async () => {
    const svc = new KafkaProducerService(makeConfig('test'));
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('en dev, gère l\'échec de connexion gracieusement', async () => {
    const svc = new KafkaProducerService(makeConfig('development'));
    // onModuleInit tries to connect but Kafka is mocked to fail
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
    // After failed connection, publish should still work (just log)
    await expect(svc.publish('order.created', 'id', { x: 1 })).resolves.toBeUndefined();
  });
});

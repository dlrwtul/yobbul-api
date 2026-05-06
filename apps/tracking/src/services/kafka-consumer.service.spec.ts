import { KafkaConsumerService } from './kafka-consumer.service';
import { ConfigService } from '@nestjs/config';

jest.mock('kafkajs', () => ({
  Kafka: jest.fn().mockImplementation(() => ({
    consumer: jest.fn().mockReturnValue({
      connect: jest.fn().mockRejectedValue(new Error('Kafka not available')),
      disconnect: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn().mockResolvedValue(undefined),
      run: jest.fn().mockResolvedValue(undefined),
    }),
  })),
  logLevel: { WARN: 1 },
}));

const makeConfig = (env: string) =>
  ({
    get: jest.fn((k: string, d?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: env,
        KAFKA_BROKERS: 'localhost:9092',
        KAFKA_GROUP_ID: 'test-group',
        KAFKA_CLIENT_ID: 'test-client',
      };
      return k in cfg ? cfg[k] : d;
    }),
  }) as unknown as ConfigService;

describe('KafkaConsumerService', () => {
  afterEach(() => jest.clearAllMocks());

  it('ne démarre pas en mode test', async () => {
    const svc = new KafkaConsumerService(makeConfig('test'));
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
  });

  it('setBroadcastFn enregistre la fonction', () => {
    const svc = new KafkaConsumerService(makeConfig('test'));
    const fn = jest.fn();
    svc.setBroadcastFn(fn);
    // No error expected
  });

  it('onModuleDestroy sans connexion ne lève pas d\'erreur', async () => {
    const svc = new KafkaConsumerService(makeConfig('test'));
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('gère l\'échec de connexion en dev gracieusement', async () => {
    const svc = new KafkaConsumerService(makeConfig('development'));
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
  });
});

import { KafkaService } from './kafka.service';
import { DispatchService } from './dispatch.service';
import { ConfigService } from '@nestjs/config';

jest.mock('kafkajs', () => ({
  Kafka: jest.fn().mockImplementation(() => ({
    producer: jest.fn().mockReturnValue({
      connect: jest.fn().mockRejectedValue(new Error('Not available')),
      disconnect: jest.fn().mockResolvedValue(undefined),
      send: jest.fn().mockResolvedValue(undefined),
    }),
    consumer: jest.fn().mockReturnValue({
      connect: jest.fn().mockRejectedValue(new Error('Not available')),
      disconnect: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn().mockResolvedValue(undefined),
      run: jest.fn().mockResolvedValue(undefined),
    }),
  })),
  logLevel: { WARN: 1 },
}));

const makeConfig = (env: string) =>
  ({ get: jest.fn((k: string, d?: unknown) => k === 'NODE_ENV' ? env : d) } as unknown as ConfigService);

const mockDispatch = { dispatchOrder: jest.fn() };

describe('KafkaService (drivers)', () => {
  afterEach(() => jest.clearAllMocks());

  it('ne démarre pas en mode test', async () => {
    const svc = new KafkaService(makeConfig('test'), mockDispatch as unknown as DispatchService);
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
  });

  it('publish() sans connexion ne lève pas d\'erreur', async () => {
    const svc = new KafkaService(makeConfig('test'), mockDispatch as unknown as DispatchService);
    await svc.onModuleInit();
    await expect(svc.publish('order.assigned', 'key', { x: 1 })).resolves.toBeUndefined();
  });

  it('onModuleDestroy sans connexion ne lève pas d\'erreur', async () => {
    const svc = new KafkaService(makeConfig('test'), mockDispatch as unknown as DispatchService);
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('gère l\'échec de connexion Kafka en dev', async () => {
    const svc = new KafkaService(makeConfig('development'), mockDispatch as unknown as DispatchService);
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
  });
});

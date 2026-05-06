import { Test, TestingModule } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'crypto';
import { TrackingService } from './tracking.service';
import { TrackingGateway } from './gateway/tracking.gateway';
import { KafkaConsumerService } from './services/kafka-consumer.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const mockGateway = { broadcastOrderStatus: jest.fn() };
const mockKafkaConsumer = { setBroadcastFn: jest.fn() };

describe('TrackingService', () => {
  let service: TrackingService;
  let jwtService: JwtService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          privateKey,
          publicKey,
          signOptions: { algorithm: 'RS256', expiresIn: '1h' },
          verifyOptions: { algorithms: ['RS256'] },
        }),
      ],
      providers: [
        TrackingService,
        { provide: TrackingGateway, useValue: mockGateway },
        { provide: KafkaConsumerService, useValue: mockKafkaConsumer },
      ],
    }).compile();

    service = module.get<TrackingService>(TrackingService);
    jwtService = module.get<JwtService>(JwtService);
    jest.clearAllMocks();
  });

  it('should be defined', () => expect(service).toBeDefined());

  describe('onModuleInit()', () => {
    it('enregistre la broadcast function dans KafkaConsumer', () => {
      service.onModuleInit();
      expect(mockKafkaConsumer.setBroadcastFn).toHaveBeenCalledWith(expect.any(Function));
    });

    it('la broadcast function appelle gateway.broadcastOrderStatus', () => {
      service.onModuleInit();
      const fn = (mockKafkaConsumer.setBroadcastFn.mock.calls[0] as [(o: string, s: string, m: string) => void])[0];
      fn('order-abc', 'assigned', 'Livreur assigné');
      expect(mockGateway.broadcastOrderStatus).toHaveBeenCalledWith('order-abc', 'assigned', 'Livreur assigné');
    });
  });

  describe('generateShareToken()', () => {
    it('génère un JWT avec order_id et type=share_token', () => {
      const result = service.generateShareToken('order-uuid-123');
      expect(result.token).toBeTruthy();
      expect(result.expires_in).toBe(3600);
      expect(result.tracking_url).toContain('order-uuid-123');
      const decoded = jwtService.verify<{ order_id: string; type: string }>(result.token);
      expect(decoded.order_id).toBe('order-uuid-123');
      expect(decoded.type).toBe('share_token');
    });

    it('tokens différents pour order_ids différents', () => {
      const t1 = service.generateShareToken('order-1');
      const t2 = service.generateShareToken('order-2');
      expect(t1.token).not.toBe(t2.token);
    });
  });
});

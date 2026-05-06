import { Test, TestingModule } from '@nestjs/testing';
import { SmsService } from './sms.service';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

const makeConfig = (nodeEnv: string) =>
  ({
    get: jest.fn((key: string, def?: unknown) => {
      const cfg: Record<string, unknown> = {
        NODE_ENV: nodeEnv,
        AT_API_KEY: 'test-at-key',
        AT_USERNAME: 'sandbox',
        AT_SENDER_ID: 'Yobbul',
      };
      return key in cfg ? cfg[key] : def;
    }),
    getOrThrow: jest.fn((key: string) => {
      const cfg: Record<string, unknown> = {
        AT_API_KEY: 'test-at-key',
        AT_USERNAME: 'sandbox',
      };
      if (!(key in cfg)) throw new Error(`Missing config: ${key}`);
      return cfg[key];
    }),
  }) as unknown as ConfigService;

async function buildService(nodeEnv: string): Promise<SmsService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      SmsService,
      { provide: ConfigService, useValue: makeConfig(nodeEnv) },
    ],
  }).compile();
  return module.get<SmsService>(SmsService);
}

describe('SmsService', () => {
  afterEach(() => jest.clearAllMocks());

  describe('sendOtp() — mode développement', () => {
    it('log le code dans la console sans appeler AfricasTalking', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      const service = await buildService('development');
      await service.sendOtp('+221771234567', '123456');
      expect(mockedAxios.post).not.toHaveBeenCalled();
      logSpy.mockRestore();
    });
  });

  describe('sendOtp() — mode production', () => {
    it('appelle l\'API AfricasTalking avec les bons paramètres', async () => {
      (mockedAxios.post as jest.Mock).mockResolvedValueOnce({ data: { SMSMessageData: { Recipients: [] } } });
      const service = await buildService('production');
      await service.sendOtp('+221771234567', '654321');

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://api.africastalking.com/version1/messaging',
        expect.stringContaining('654321'),
        expect.objectContaining({
          headers: expect.objectContaining({ apiKey: 'test-at-key' }),
        }),
      );
    });

    it('propage l\'erreur si AfricasTalking échoue', async () => {
      (mockedAxios.post as jest.Mock).mockRejectedValueOnce(new Error('Network error'));
      const service = await buildService('production');
      await expect(service.sendOtp('+221771234567', '000000')).rejects.toThrow('Network error');
    });
  });
});

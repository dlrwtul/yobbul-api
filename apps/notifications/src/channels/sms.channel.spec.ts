import { SmsChannel } from './sms.channel';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

const makeConfig = (env: string) =>
  ({
    get: jest.fn((k: string, d?: unknown) => {
      const cfg: Record<string, unknown> = { NODE_ENV: env, AT_SENDER_ID: 'Yobbul' };
      return k in cfg ? cfg[k] : d;
    }),
    getOrThrow: jest.fn((k: string) => ({
      AT_API_KEY: 'test-key', AT_USERNAME: 'sandbox',
    }[k])),
  }) as unknown as ConfigService;

describe('SmsChannel', () => {
  afterEach(() => jest.clearAllMocks());

  it('en dev, log sans appeler l\'API', async () => {
    const ch = new SmsChannel(makeConfig('development'));
    await ch.send('+221771234567', 'Test message');
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  it('en production, appelle l\'API AfricasTalking', async () => {
    (mockedAxios.post as jest.Mock).mockResolvedValueOnce({ data: {} });
    const ch = new SmsChannel(makeConfig('production'));
    await ch.send('+221771234567', 'Hello');
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.africastalking.com/version1/messaging',
      expect.stringContaining('Hello'),
      expect.objectContaining({ headers: expect.objectContaining({ apiKey: 'test-key' }) }),
    );
  });
});

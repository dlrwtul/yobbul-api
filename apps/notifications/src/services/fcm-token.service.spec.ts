import { FcmTokenService } from './fcm-token.service';
import type Redis from 'ioredis';

const mockStore = new Map<string, string>();
const mockRedis = {
  set: jest.fn((k: string, v: string) => { mockStore.set(k, v); return Promise.resolve('OK'); }),
  get: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
} as unknown as Redis;

describe('FcmTokenService', () => {
  let svc: FcmTokenService;

  beforeEach(() => {
    mockStore.clear();
    jest.clearAllMocks();
    (mockRedis.set as jest.Mock).mockImplementation((k: string, v: string) => {
      mockStore.set(k, v); return Promise.resolve('OK');
    });
    (mockRedis.get as jest.Mock).mockImplementation((k: string) => Promise.resolve(mockStore.get(k) ?? null));
    svc = new FcmTokenService(mockRedis);
  });

  it('register() enregistre le token avec TTL', async () => {
    await svc.register('user-1', 'token-abc');
    expect(mockRedis.set).toHaveBeenCalledWith('fcm:token:user-1', 'token-abc', 'EX', expect.any(Number));
    expect(mockStore.get('fcm:token:user-1')).toBe('token-abc');
  });

  it('getToken() retourne le token', async () => {
    await svc.register('user-1', 'token-abc');
    const t = await svc.getToken('user-1');
    expect(t).toBe('token-abc');
  });

  it('getToken() retourne null si aucun token', async () => {
    const t = await svc.getToken('unknown');
    expect(t).toBeNull();
  });

  it('getTokens() retourne uniquement les users avec token', async () => {
    await svc.register('u1', 'tok-1');
    await svc.register('u3', 'tok-3');
    const tokens = await svc.getTokens(['u1', 'u2', 'u3']);
    expect(tokens).toHaveLength(2);
    expect(tokens).toEqual(expect.arrayContaining([
      { userId: 'u1', token: 'tok-1' },
      { userId: 'u3', token: 'tok-3' },
    ]));
  });
});

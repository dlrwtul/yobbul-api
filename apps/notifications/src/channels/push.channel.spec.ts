import { PushChannel, FirebaseMessaging } from './push.channel';
import { ConfigService } from '@nestjs/config';

const makeConfig = (env: string) =>
  ({
    get: jest.fn((k: string, d?: unknown) => k === 'NODE_ENV' ? env : d),
  }) as unknown as ConfigService;

describe('PushChannel', () => {
  describe('en mode dev (messaging=null)', () => {
    it('log le message sans erreur', async () => {
      const ch = new PushChannel(makeConfig('development'), null);
      const ok = await ch.send({ token: 'fake-token-xyz', title: 'Test', body: 'body' });
      expect(ok).toBe(true);
    });
  });

  describe('en production avec retry 3x', () => {
    it('retourne true au premier succès', async () => {
      const mockSend = jest.fn().mockResolvedValueOnce('msg-id-1');
      const messaging: FirebaseMessaging = { send: mockSend };
      const ch = new PushChannel(makeConfig('production'), messaging);

      const ok = await ch.send({ token: 'real-token', title: 'Hi', body: 'Ici' });
      expect(ok).toBe(true);
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('retry 3x puis retourne false sans crasher si FCM échoue', async () => {
      jest.useFakeTimers();
      const mockSend = jest
        .fn()
        .mockRejectedValueOnce(new Error('FCM down 1'))
        .mockRejectedValueOnce(new Error('FCM down 2'))
        .mockRejectedValueOnce(new Error('FCM down 3'));

      const messaging: FirebaseMessaging = { send: mockSend };
      const ch = new PushChannel(makeConfig('production'), messaging);

      const promise = ch.send({ token: 'x', title: 'T', body: 'B' });
      await jest.runAllTimersAsync();

      const ok = await promise;
      expect(ok).toBe(false);
      expect(mockSend).toHaveBeenCalledTimes(3);
      jest.useRealTimers();
    });

    it('réussit au 2ème essai après un échec initial', async () => {
      jest.useFakeTimers();
      const mockSend = jest
        .fn()
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce('msg-id-2');

      const ch = new PushChannel(makeConfig('production'), { send: mockSend });
      const promise = ch.send({ token: 't', title: 'T', body: 'B' });
      await jest.runAllTimersAsync();

      expect(await promise).toBe(true);
      expect(mockSend).toHaveBeenCalledTimes(2);
      jest.useRealTimers();
    });

    it('inclut data dans le payload envoyé', async () => {
      const mockSend = jest.fn().mockResolvedValueOnce('ok');
      const ch = new PushChannel(makeConfig('production'), { send: mockSend });

      await ch.send({
        token: 'tok', title: 'T', body: 'B',
        data: { orderId: 'order-1', type: 'order.created' },
      });

      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'tok',
          notification: { title: 'T', body: 'B' },
          data: { orderId: 'order-1', type: 'order.created' },
        }),
      );
    });
  });

  describe('sendBulk()', () => {
    it('compte le nombre de messages envoyés avec succès', async () => {
      const ch = new PushChannel(makeConfig('development'), null);
      const count = await ch.sendBulk([
        { token: 't1', title: 'T', body: 'B' },
        { token: 't2', title: 'T', body: 'B' },
        { token: 't3', title: 'T', body: 'B' },
      ]);
      expect(count).toBe(3);
    });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.service';
import { PushChannel } from './channels/push.channel';
import { SmsChannel } from './channels/sms.channel';
import { EmailChannel } from './channels/email.channel';
import { FcmTokenService } from './services/fcm-token.service';
import { NotificationLogService } from './services/notification-log.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';
import { PrismaService } from '@app/prisma';
import { KAFKA_TOPICS } from '@app/events';
import { BulkTargetDto } from './dto/bulk-push.dto';

const CLIENT_ID = 'client-uuid-001';
const DRIVER_USER_ID = 'driver-user-uuid-001';
const DRIVER_ID = 'driver-uuid-001';
const ORDER_ID = 'order-uuid-001';

const mockClient = {
  id: CLIENT_ID, firstName: 'Amadou', lastName: 'Diallo',
  phone: '+221771234567', email: 'amadou@test.sn', isActive: true, roles: ['client'],
};

const mockDriverUser = {
  id: DRIVER_USER_ID, firstName: 'Ibrahima', lastName: 'Mbaye',
  phone: '+221774000000', email: null, isActive: true, roles: ['driver'],
};

const mockOrder = { id: ORDER_ID, clientId: CLIENT_ID, driverId: DRIVER_ID, client: mockClient };

const mockPrisma = {
  order: { findUnique: jest.fn() },
  user: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
};
const mockPush = { send: jest.fn().mockResolvedValue(true), sendBulk: jest.fn() };
const mockSms = { send: jest.fn().mockResolvedValue(undefined) };
const mockEmail = { send: jest.fn().mockResolvedValue(undefined) };
const mockFcmToken = { getToken: jest.fn(), getTokens: jest.fn() };
const mockLog = { save: jest.fn().mockResolvedValue(undefined) };
const mockKafka = { setHandler: jest.fn() };

async function buildService(): Promise<NotificationsService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      NotificationsService,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: PushChannel, useValue: mockPush },
      { provide: SmsChannel, useValue: mockSms },
      { provide: EmailChannel, useValue: mockEmail },
      { provide: FcmTokenService, useValue: mockFcmToken },
      { provide: NotificationLogService, useValue: mockLog },
      { provide: KafkaConsumerService, useValue: mockKafka },
    ],
  }).compile();
  return module.get<NotificationsService>(NotificationsService);
}

describe('NotificationsService', () => {
  let service: NotificationsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockPrisma.order.findUnique.mockResolvedValue(mockOrder);
    mockPrisma.user.findFirst.mockResolvedValue(mockDriverUser);
    mockPrisma.user.findUnique.mockResolvedValue({ phone: mockDriverUser.phone });
    mockPrisma.user.findMany.mockResolvedValue([{ id: CLIENT_ID }, { id: 'client-002' }]);
    mockPush.send.mockResolvedValue(true);
    mockPush.sendBulk.mockResolvedValue(2);
    mockSms.send.mockResolvedValue(undefined);
    mockFcmToken.getToken.mockResolvedValue('fcm-test-token-xyz');
    mockFcmToken.getTokens.mockResolvedValue([
      { userId: CLIENT_ID, token: 'tok-1' },
      { userId: 'client-002', token: 'tok-2' },
    ]);
    mockLog.save.mockResolvedValue(undefined);
    service = await buildService();
  });

  it('enregistre le handler Kafka à la construction', () => {
    expect(mockKafka.setHandler).toHaveBeenCalledWith(expect.any(Function));
  });

  // ── Event dispatcher ────────────────────────────────────────────────────────
  describe('handleEvent()', () => {
    it('route vers handleOrderCreated', async () => {
      const spy = jest.spyOn(service, 'handleOrderCreated');
      await service.handleEvent(KAFKA_TOPICS.ORDER_CREATED, { orderId: ORDER_ID, clientId: CLIENT_ID });
      expect(spy).toHaveBeenCalled();
    });

    it('ignore un topic inconnu', async () => {
      await expect(service.handleEvent('unknown.topic', {})).resolves.toBeUndefined();
    });
  });

  // ── order.created ───────────────────────────────────────────────────────────
  describe('handleOrderCreated()', () => {
    it('envoie push au client', async () => {
      await service.handleOrderCreated({ orderId: ORDER_ID, clientId: CLIENT_ID });
      expect(mockFcmToken.getToken).toHaveBeenCalledWith(CLIENT_ID);
      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'fcm-test-token-xyz',
          title: expect.stringContaining('Commande confirmée'),
        }),
      );
      expect(mockLog.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: CLIENT_ID, channel: 'push' }),
      );
    });

    it('log même si aucun token FCM', async () => {
      mockFcmToken.getToken.mockResolvedValueOnce(null);
      await service.handleOrderCreated({ orderId: ORDER_ID, clientId: CLIENT_ID });
      expect(mockPush.send).not.toHaveBeenCalled();
      expect(mockLog.save).toHaveBeenCalled();
    });
  });

  // ── order.assigned ──────────────────────────────────────────────────────────
  describe('handleOrderAssigned()', () => {
    it('envoie push au client ET au livreur', async () => {
      await service.handleOrderAssigned({ orderId: ORDER_ID, driverId: DRIVER_ID });

      expect(mockPush.send).toHaveBeenCalledTimes(2);
      // Client notification
      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining('Livreur assigné') }),
      );
      // Driver notification
      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining('Nouvelle mission') }),
      );
    });

    it('ignore si la commande n\'existe pas', async () => {
      mockPrisma.order.findUnique.mockResolvedValueOnce(null);
      await service.handleOrderAssigned({ orderId: 'unknown', driverId: DRIVER_ID });
      expect(mockPush.send).not.toHaveBeenCalled();
    });
  });

  // ── order.collected ─────────────────────────────────────────────────────────
  describe('handleOrderCollected()', () => {
    it('envoie push + SMS au client', async () => {
      await service.handleOrderCollected({ orderId: ORDER_ID, driverId: DRIVER_ID });

      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining('Colis collecté') }),
      );
      expect(mockSms.send).toHaveBeenCalledWith(
        mockClient.phone,
        expect.stringContaining('pris en charge'),
      );
    });
  });

  // ── order.delivered ─────────────────────────────────────────────────────────
  describe('handleOrderDelivered()', () => {
    it('envoie push + SMS client ET push livreur', async () => {
      await service.handleOrderDelivered({
        orderId: ORDER_ID, driverId: DRIVER_ID, clientId: CLIENT_ID,
      });

      expect(mockPush.send).toHaveBeenCalledTimes(2);
      expect(mockSms.send).toHaveBeenCalledWith(
        mockClient.phone,
        expect.stringContaining('confirmée'),
      );
      // Verify driver push
      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining('Mission terminée') }),
      );
    });
  });

  // ── driver.payout_sent ──────────────────────────────────────────────────────
  describe('handleDriverPayoutSent()', () => {
    it('envoie push + SMS au livreur avec le montant', async () => {
      await service.handleDriverPayoutSent({
        driverId: DRIVER_ID, userId: DRIVER_USER_ID,
        amount: 45000, currency: 'FCFA', sentAt: new Date().toISOString(),
      } as never);

      expect(mockPush.send).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('45'),
          title: expect.stringContaining('Virement'),
        }),
      );
      expect(mockSms.send).toHaveBeenCalledWith(
        mockDriverUser.phone,
        expect.stringContaining('FCFA'),
      );
    });
  });

  // ── bulkPush() ──────────────────────────────────────────────────────────────
  describe('bulkPush()', () => {
    it('all_clients → envoie à tous les clients avec tokens FCM', async () => {
      const result = await service.bulkPush({
        target: BulkTargetDto.ALL_CLIENTS,
        title: 'Promo weekend',
        body: '-30% sur toutes les livraisons',
      });

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ roles: { has: 'client' } }) }),
      );
      expect(mockFcmToken.getTokens).toHaveBeenCalledWith([CLIENT_ID, 'client-002']);
      expect(mockPush.sendBulk).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ token: 'tok-1', title: 'Promo weekend' }),
          expect.objectContaining({ token: 'tok-2' }),
        ]),
      );
      expect(result.sent).toBe(2);
      expect(result.recipients).toBe(2);
    });

    it('all_drivers → filtre sur role=driver', async () => {
      await service.bulkPush({
        target: BulkTargetDto.ALL_DRIVERS, title: 'Info', body: 'Bonus weekend',
      });
      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ roles: { has: 'driver' } }) }),
      );
    });

    it('segment → utilise user_ids explicites', async () => {
      mockFcmToken.getTokens.mockResolvedValueOnce([{ userId: 'u1', token: 'tok-u1' }]);
      await service.bulkPush({
        target: BulkTargetDto.SEGMENT,
        title: 'VIP', body: 'Offre exclusive',
        user_ids: ['u1', 'u2'],
      });
      expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
      expect(mockFcmToken.getTokens).toHaveBeenCalledWith(['u1', 'u2']);
    });
  });
});

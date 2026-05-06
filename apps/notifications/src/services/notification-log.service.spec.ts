import { NotificationLogService } from './notification-log.service';
import { PrismaService } from '@app/prisma';

const mockPrisma = {
  notificationLog: { create: jest.fn() },
} as unknown as PrismaService;

describe('NotificationLogService', () => {
  let svc: NotificationLogService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new NotificationLogService(mockPrisma);
  });

  it('save() crée un log dans Prisma', async () => {
    (mockPrisma.notificationLog.create as jest.Mock).mockResolvedValueOnce({});
    await svc.save({ userId: 'u1', channel: 'push', title: 'T', body: 'B' });
    expect(mockPrisma.notificationLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'u1', channel: 'push', title: 'T', body: 'B' }),
      }),
    );
  });

  it('ne lève pas d\'erreur si la DB échoue', async () => {
    (mockPrisma.notificationLog.create as jest.Mock).mockRejectedValueOnce(new Error('DB down'));
    await expect(
      svc.save({ userId: 'u1', channel: 'sms', body: 'B' }),
    ).resolves.toBeUndefined();
  });
});

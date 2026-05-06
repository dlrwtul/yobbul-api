import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import type { NotificationChannel } from '@prisma/client';

export interface LogEntry {
  userId: string;
  channel: NotificationChannel;
  title?: string;
  body: string;
  data?: Record<string, string>;
}

@Injectable()
export class NotificationLogService {
  private readonly logger = new Logger(NotificationLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async save(entry: LogEntry): Promise<void> {
    try {
      await this.prisma.notificationLog.create({
        data: {
          userId: entry.userId,
          channel: entry.channel,
          title: entry.title,
          body: entry.body,
          data: entry.data,
          sentAt: new Date(),
        },
      });
    } catch (err) {
      this.logger.error(`NotificationLog save failed for user ${entry.userId}`, (err as Error).message);
    }
  }
}

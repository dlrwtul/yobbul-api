import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import { KAFKA_TOPICS } from '@app/events';
import { PushChannel } from './channels/push.channel';
import { SmsChannel } from './channels/sms.channel';
import { EmailChannel } from './channels/email.channel';
import { FcmTokenService } from './services/fcm-token.service';
import { NotificationLogService } from './services/notification-log.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';
import { BulkPushDto, BulkTargetDto } from './dto/bulk-push.dto';

interface OrderCreatedPayload { orderId: string; clientId: string }
interface OrderAssignedPayload { orderId: string; driverId: string }
interface OrderCollectedPayload { orderId: string; driverId: string }
interface OrderDeliveredPayload { orderId: string; driverId: string; clientId: string }
interface DriverPayoutPayload { driverId: string; userId: string; amount: number; currency: string }

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushChannel,
    private readonly sms: SmsChannel,
    private readonly email: EmailChannel,
    private readonly fcmToken: FcmTokenService,
    private readonly log: NotificationLogService,
    private readonly kafka: KafkaConsumerService,
  ) {
    // Register Kafka handler immediately during DI so it's ready before onModuleInit
    this.kafka.setHandler((topic, payload) => this.handleEvent(topic, payload));
  }

  // ─── Kafka event dispatcher ─────────────────────────────────────────────────

  async handleEvent(topic: string, payload: unknown): Promise<void> {
    switch (topic) {
      case KAFKA_TOPICS.ORDER_CREATED:
        return this.handleOrderCreated(payload as OrderCreatedPayload);
      case KAFKA_TOPICS.ORDER_ASSIGNED:
        return this.handleOrderAssigned(payload as OrderAssignedPayload);
      case KAFKA_TOPICS.ORDER_COLLECTED:
        return this.handleOrderCollected(payload as OrderCollectedPayload);
      case KAFKA_TOPICS.ORDER_DELIVERED:
        return this.handleOrderDelivered(payload as OrderDeliveredPayload);
      case KAFKA_TOPICS.DRIVER_PAYOUT_SENT:
        return this.handleDriverPayoutSent(payload as DriverPayoutPayload);
      default:
        this.logger.warn(`Topic non géré: ${topic}`);
    }
  }

  // ─── Event handlers ────────────────────────────────────────────────────────

  async handleOrderCreated(payload: OrderCreatedPayload): Promise<void> {
    await this.sendPushToUser(
      payload.clientId,
      'Commande confirmée ✅',
      'Votre commande est enregistrée. Recherche d\'un livreur en cours…',
      { orderId: payload.orderId, type: 'order.created' },
    );
  }

  async handleOrderAssigned(payload: OrderAssignedPayload): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: payload.orderId } });
    if (!order) return;

    const driverUser = await this.prisma.user.findFirst({
      where: { driver: { id: payload.driverId } },
      select: { id: true, firstName: true, lastName: true },
    });
    const driverName = driverUser ? `${driverUser.firstName} ${driverUser.lastName}`.trim() : 'Un livreur';

    await this.sendPushToUser(
      order.clientId,
      'Livreur assigné 🛵',
      `${driverName} est en route vers vous !`,
      { orderId: payload.orderId, type: 'order.assigned', driverId: payload.driverId },
    );

    if (driverUser) {
      await this.sendPushToUser(
        driverUser.id,
        'Nouvelle mission acceptée',
        'Votre mission est confirmée. Suivez la navigation.',
        { orderId: payload.orderId, type: 'order.assigned' },
      );
    }
  }

  async handleOrderCollected(payload: OrderCollectedPayload): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: payload.orderId },
      include: { client: true },
    });
    if (!order?.client) return;

    await this.sendPushToUser(
      order.clientId,
      'Colis collecté 📦',
      'Votre colis est pris en charge par le livreur !',
      { orderId: payload.orderId, type: 'order.collected' },
    );

    await this.sendSmsToUser(
      order.client.phone,
      order.clientId,
      'Yobbul : Votre colis est pris en charge. Suivez la livraison dans l\'app.',
    );
  }

  async handleOrderDelivered(payload: OrderDeliveredPayload): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: payload.orderId },
      include: { client: true },
    });
    if (!order?.client) return;

    await this.sendPushToUser(
      payload.clientId,
      'Livraison confirmée ✅',
      'Notez votre expérience et aidez-nous à améliorer le service.',
      { orderId: payload.orderId, type: 'order.delivered' },
    );

    await this.sendSmsToUser(
      order.client.phone,
      payload.clientId,
      'Yobbul : Livraison confirmée. Notez votre livreur dans l\'app.',
    );

    const driverUser = await this.prisma.user.findFirst({
      where: { driver: { id: payload.driverId } },
      select: { id: true },
    });
    if (driverUser) {
      await this.sendPushToUser(
        driverUser.id,
        'Mission terminée 🎉',
        'Vos gains ont été crédités sur votre compte.',
        { orderId: payload.orderId, type: 'order.delivered' },
      );
    }
  }

  async handleDriverPayoutSent(payload: DriverPayoutPayload): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.userId },
      select: { phone: true },
    });

    const msg = `Virement de ${payload.amount.toLocaleString('fr-FR')} ${payload.currency} envoyé`;
    await this.sendPushToUser(
      payload.userId,
      'Virement effectué 💰',
      msg,
      { amount: String(payload.amount), type: 'driver.payout_sent' },
    );

    if (user?.phone) {
      await this.sendSmsToUser(user.phone, payload.userId, `Yobbul Pro : ${msg}. Consultez l'app pour le détail.`);
    }
  }

  // ─── Bulk push (admin) ─────────────────────────────────────────────────────

  async bulkPush(dto: BulkPushDto): Promise<{ sent: number; target: string; recipients: number }> {
    const userIds = await this.resolveTargetUserIds(dto);
    const tokens = await this.fcmToken.getTokens(userIds);

    const sent = await this.push.sendBulk(
      tokens.map((t) => ({ token: t.token, title: dto.title, body: dto.body, data: dto.data })),
    );

    // Log one entry per user
    await Promise.all(
      tokens.map((t) =>
        this.log.save({
          userId: t.userId,
          channel: 'push',
          title: dto.title,
          body: dto.body,
          data: dto.data,
        }),
      ),
    );

    return { sent, target: dto.target, recipients: tokens.length };
  }

  private async resolveTargetUserIds(dto: BulkPushDto): Promise<string[]> {
    if (dto.target === BulkTargetDto.SEGMENT) {
      return dto.user_ids ?? [];
    }

    const role = dto.target === BulkTargetDto.ALL_CLIENTS ? 'client' : 'driver';
    const users = await this.prisma.user.findMany({
      where: { isActive: true, roles: { has: role } },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async sendPushToUser(
    userId: string,
    title: string,
    body: string,
    data?: Record<string, string>,
  ): Promise<void> {
    const token = await this.fcmToken.getToken(userId);
    if (token) {
      await this.push.send({ token, title, body, data });
    }
    await this.log.save({ userId, channel: 'push', title, body, data });
  }

  private async sendSmsToUser(phone: string, userId: string, message: string): Promise<void> {
    await this.sms.send(phone, message);
    await this.log.save({ userId, channel: 'sms', body: message });
  }
}

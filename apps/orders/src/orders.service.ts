import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Order, OrderStatus, Prisma, PackageType, WeightRange, PaymentMethod } from '@prisma/client';
import { PrismaService } from '@app/prisma';
import { KAFKA_TOPICS } from '@app/events';
import { AiPricingService } from './services/ai-pricing.service';
import { S3UploadService } from './services/s3-upload.service';
import { KafkaProducerService } from './services/kafka-producer.service';
import { OrderCodeService } from './services/order-code.service';
import type { EstimateOrderDto } from './dto/estimate-order.dto';
import type { CreateOrderDto } from './dto/create-order.dto';
import type { CancelOrderDto } from './dto/cancel-order.dto';
import type { RateOrderDto } from './dto/rate-order.dto';
import type { ConfirmPickupDto } from './dto/confirm-pickup.dto';
import type { ConfirmDeliveryDto } from './dto/confirm-delivery.dto';
import type { ListOrdersDto } from './dto/list-orders.dto';
import type { PriceEstimate } from './services/ai-pricing.service';

const ACTIVE_STATUSES: OrderStatus[] = [
  'pending', 'searching', 'assigned', 'collecting', 'delivering',
];

const CANCEL_FEE_CLIENT = 250;
const CANCEL_FEE_DRIVER_COMPENSATION = 150;
const FREE_CANCEL_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

export interface PaginatedOrders {
  data: Order[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CancelResult {
  order: Order;
  fee_charged: number;
  driver_compensation: number;
}

export interface CreateOrderResult {
  order: Order;
  pickup_code: string;
  delivery_code: string;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiPricingService,
    private readonly s3: S3UploadService,
    private readonly kafka: KafkaProducerService,
    private readonly codes: OrderCodeService,
  ) {}

  // ─── Estimate ─────────────────────────────────────────────────────────────

  async estimate(dto: EstimateOrderDto): Promise<PriceEstimate> {
    return this.ai.estimate({
      pickup_lat: dto.pickup.lat,
      pickup_lng: dto.pickup.lng,
      dropoff_lat: dto.dropoff.lat,
      dropoff_lng: dto.dropoff.lng,
      package_type: dto.package_type,
      vehicle_type: dto.vehicle_type,
      weight_range: dto.weight_range,
    });
  }

  // ─── Create Order ──────────────────────────────────────────────────────────

  async create(dto: CreateOrderDto, clientId: string): Promise<CreateOrderResult> {
    const active = await this.prisma.order.findFirst({
      where: { clientId, status: { in: ACTIVE_STATUSES } },
    });
    if (active) {
      throw new ConflictException('Vous avez déjà une commande active en cours');
    }

    const pricing = await this.ai.estimate({
      pickup_lat: dto.pickup.lat,
      pickup_lng: dto.pickup.lng,
      dropoff_lat: dto.dropoff.lat,
      dropoff_lng: dto.dropoff.lng,
      package_type: dto.package_type,
      vehicle_type: dto.vehicle_type,
      weight_range: dto.weight_range,
    });

    const pickupCodePlain = this.codes.generate();
    const deliveryCodePlain = this.codes.generate();
    const [pickupCodeHash, deliveryCodeHash] = await Promise.all([
      this.codes.hash(pickupCodePlain),
      this.codes.hash(deliveryCodePlain),
    ]);

    const order = await this.prisma.order.create({
      data: {
        clientId,
        status: 'searching',
        pickupAddress: dto.pickup.address,
        pickupLat: dto.pickup.lat,
        pickupLng: dto.pickup.lng,
        dropoffAddress: dto.dropoff.address,
        dropoffLat: dto.dropoff.lat,
        dropoffLng: dto.dropoff.lng,
        packageType: dto.package_type as unknown as PackageType,
        weightRange: dto.weight_range as unknown as WeightRange,
        specialInstructions: dto.special_instructions,
        paymentMethod: dto.payment_method as unknown as PaymentMethod,
        distanceKm: pricing.distance_km,
        basePrice: pricing.base_price,
        surgeMultiplier: pricing.surge_multiplier,
        finalPrice: pricing.final_price,
        etaMinutes: pricing.eta_max,
        pickupCode: pickupCodeHash,
        deliveryCode: deliveryCodeHash,
        recipientPhone: dto.recipient_phone,
      },
    });

    await this.kafka.publish(KAFKA_TOPICS.ORDER_CREATED, order.id, {
      orderId: order.id,
      clientId,
      pickupLat: dto.pickup.lat,
      pickupLng: dto.pickup.lng,
      finalPrice: pricing.final_price,
      paymentMethod: dto.payment_method,
      createdAt: order.createdAt.toISOString(),
    });

    return { order, pickup_code: pickupCodePlain, delivery_code: deliveryCodePlain };
  }

  // ─── List Orders ───────────────────────────────────────────────────────────

  async list(query: ListOrdersDto, clientId: string): Promise<PaginatedOrders> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.OrderWhereInput = {
      clientId,
      ...(query.status ? { status: query.status as OrderStatus } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  // ─── Get Order ─────────────────────────────────────────────────────────────

  async findOne(id: string, userId: string, role: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Commande introuvable');

    if (role === 'client' && order.clientId !== userId) {
      throw new ForbiddenException('Accès refusé — cette commande ne vous appartient pas');
    }

    return order;
  }

  // ─── Cancel Order ──────────────────────────────────────────────────────────

  async cancel(id: string, dto: CancelOrderDto, clientId: string): Promise<CancelResult> {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Commande introuvable');
    if (order.clientId !== clientId) throw new ForbiddenException('Accès refusé');

    const nonCancellable: OrderStatus[] = [
      'delivered', 'cancelled', 'failed', 'collecting', 'delivering',
    ];
    if (nonCancellable.includes(order.status)) {
      throw new BadRequestException(
        `Impossible d'annuler une commande avec le statut "${order.status}"`,
      );
    }

    const ageMs = Date.now() - order.createdAt.getTime();
    const isEarly = ageMs < FREE_CANCEL_WINDOW_MS;
    const isAssigned = order.status === 'assigned';

    let feeCharged = 0;
    let driverCompensation = 0;

    if (!isEarly || isAssigned) {
      feeCharged = CANCEL_FEE_CLIENT;
    }
    if (isAssigned) {
      driverCompensation = CANCEL_FEE_DRIVER_COMPENSATION;
    }

    const [updatedOrder] = await Promise.all([
      this.prisma.order.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledBy: 'client',
          cancelReason: dto.reason ?? 'Annulé par le client',
        },
      }),
      feeCharged > 0
        ? this.prisma.user.update({
            where: { id: clientId },
            data: { yobbulCredits: { decrement: feeCharged } },
          })
        : Promise.resolve(null),
      isAssigned && order.driverId
        ? this.prisma.driverEarning.create({
            data: {
              driverId: order.driverId,
              orderId: order.id,
              grossAmount: driverCompensation,
              commission: 0,
              netAmount: driverCompensation,
            },
          })
        : Promise.resolve(null),
    ]);

    await this.kafka.publish(KAFKA_TOPICS.ORDER_CANCELLED, id, {
      orderId: id,
      cancelledBy: 'client',
      reason: dto.reason,
      feeCharged,
      driverCompensation,
      cancelledAt: new Date().toISOString(),
    });

    return { order: updatedOrder, fee_charged: feeCharged, driver_compensation: driverCompensation };
  }

  // ─── Rate Order ────────────────────────────────────────────────────────────

  async rate(id: string, dto: RateOrderDto, clientId: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Commande introuvable');
    if (order.clientId !== clientId) throw new ForbiddenException('Accès refusé');

    if (order.status !== 'delivered') {
      throw new BadRequestException('Vous ne pouvez noter que les commandes livrées');
    }
    if (order.clientRating !== null) {
      throw new BadRequestException('Cette commande a déjà été notée');
    }

    const [updated] = await Promise.all([
      this.prisma.order.update({ where: { id }, data: { clientRating: dto.rating } }),
      order.driverId ? this.updateDriverRating(order.driverId, dto.rating) : Promise.resolve(null),
    ]);

    return updated;
  }

  private async updateDriverRating(driverId: string, newRating: number): Promise<void> {
    const driver = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!driver) return;
    const prev = Number(driver.rating);
    const total = driver.totalDeliveries;
    const updated = total > 0 ? (prev * total + newRating) / (total + 1) : newRating;
    await this.prisma.driver.update({
      where: { id: driverId },
      data: { rating: Math.round(updated * 100) / 100 },
    });
  }

  // ─── Confirm Pickup ────────────────────────────────────────────────────────

  async confirmPickup(id: string, dto: ConfirmPickupDto, driverUserId: string): Promise<Order> {
    const driver = await this.prisma.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) throw new ForbiddenException('Profil livreur introuvable');

    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Commande introuvable');
    if (order.driverId !== driver.id) throw new ForbiddenException('Cette commande ne vous est pas assignée');

    if (!['assigned', 'collecting'].includes(order.status)) {
      throw new BadRequestException(`Statut invalide pour la collecte: "${order.status}"`);
    }

    if (!order.pickupCode) throw new BadRequestException('Code de collecte manquant');
    const isValid = await this.codes.verify(dto.pickup_code, order.pickupCode);
    if (!isValid) throw new BadRequestException('Code de collecte incorrect');

    const photoUrl = await this.s3.uploadBase64(
      dto.package_photo,
      `orders/${id}/pickup-${Date.now()}.jpg`,
    );

    const updated = await this.prisma.order.update({
      where: { id },
      data: { status: 'delivering', packagePhotoUrl: photoUrl, collectedAt: new Date() },
    });

    await this.kafka.publish(KAFKA_TOPICS.ORDER_COLLECTED, id, {
      orderId: id,
      driverId: driver.id,
      photoUrl,
      collectedAt: updated.collectedAt?.toISOString(),
    });

    return updated;
  }

  // ─── Confirm Delivery ──────────────────────────────────────────────────────

  async confirmDelivery(id: string, dto: ConfirmDeliveryDto, driverUserId: string): Promise<Order> {
    const driver = await this.prisma.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) throw new ForbiddenException('Profil livreur introuvable');

    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Commande introuvable');
    if (order.driverId !== driver.id) throw new ForbiddenException('Cette commande ne vous est pas assignée');

    if (order.status !== 'delivering') {
      throw new BadRequestException(`Statut invalide pour la livraison: "${order.status}"`);
    }

    if (!order.deliveryCode) throw new BadRequestException('Code de livraison manquant');
    const isValid = await this.codes.verify(dto.delivery_code, order.deliveryCode);
    if (!isValid) throw new BadRequestException('Code de livraison incorrect');

    const proofUrl = await this.s3.uploadBase64(
      dto.proof_photo,
      `orders/${id}/proof-${Date.now()}.jpg`,
    );

    const deliveredAt = new Date();
    const commission = Number(order.finalPrice) * (Number(driver.commissionRate) / 100);

    const [updated] = await Promise.all([
      this.prisma.order.update({
        where: { id },
        data: { status: 'delivered', proofPhotoUrl: proofUrl, deliveredAt },
      }),
      this.prisma.driver.update({
        where: { id: driver.id },
        data: { totalDeliveries: { increment: 1 } },
      }),
      this.prisma.driverEarning.create({
        data: {
          driverId: driver.id,
          orderId: id,
          grossAmount: order.finalPrice,
          commission,
          netAmount: Number(order.finalPrice) - commission,
        },
      }),
    ]);

    await this.kafka.publish(KAFKA_TOPICS.ORDER_DELIVERED, id, {
      orderId: id,
      driverId: driver.id,
      clientId: order.clientId,
      proofPhotoUrl: proofUrl,
      deliveredAt: deliveredAt.toISOString(),
    });

    return updated;
  }
}

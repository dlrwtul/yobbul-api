import { Injectable, NotFoundException, ConflictException, Inject } from '@nestjs/common';
import type { Driver, Prisma, VehicleType } from '@prisma/client';
import { PrismaService } from '@app/prisma';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from './services/dispatch.service';
import { S3UploadService } from './services/s3-upload.service';
import { DispatchService } from './services/dispatch.service';
import { KafkaService } from './services/kafka.service';
import type { RegisterDriverDto } from './dto/register-driver.dto';
import type { UpdateLocationDto } from './dto/update-location.dto';
import type { RejectMissionDto } from './dto/reject-mission.dto';
import { ConfigService } from '@nestjs/config';

// Minimal geo-command type extension for ioredis
type GeoRedis = Redis & {
  geoadd(key: string, lng: number, lat: number, member: string): Promise<number>;
  zrem(key: string, member: string): Promise<number>;
};

@Injectable()
export class DriversService {
  private readonly city: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly s3: S3UploadService,
    private readonly dispatch: DispatchService,
    private readonly kafka: KafkaService,
    private readonly config: ConfigService,
  ) {
    this.city = config.get<string>('CITY', 'dakar');
  }

  // ─── Register ──────────────────────────────────────────────────────────────

  async register(dto: RegisterDriverDto, userId: string): Promise<Driver> {
    const existing = await this.prisma.driver.findUnique({ where: { userId } });
    if (existing) throw new ConflictException('Profil livreur déjà existant');

    const ts = Date.now();
    const [cniRecto, cniVerso, selfieUrl, vehicleReg, insuranceUrl, frontUrl, rearUrl] =
      await Promise.all([
        this.s3.uploadBase64(dto.cni_recto, `kyc/${userId}/cni-recto-${ts}.jpg`),
        this.s3.uploadBase64(dto.cni_verso, `kyc/${userId}/cni-verso-${ts}.jpg`),
        this.s3.uploadBase64(dto.selfie, `kyc/${userId}/selfie-${ts}.jpg`),
        dto.vehicle_registration
          ? this.s3.uploadBase64(dto.vehicle_registration, `kyc/${userId}/vehicle-reg-${ts}.jpg`)
          : Promise.resolve(undefined),
        dto.insurance
          ? this.s3.uploadBase64(dto.insurance, `kyc/${userId}/insurance-${ts}.jpg`)
          : Promise.resolve(undefined),
        dto.vehicle_photo_front
          ? this.s3.uploadBase64(dto.vehicle_photo_front, `kyc/${userId}/vehicle-front-${ts}.jpg`)
          : Promise.resolve(undefined),
        dto.vehicle_photo_rear
          ? this.s3.uploadBase64(dto.vehicle_photo_rear, `kyc/${userId}/vehicle-rear-${ts}.jpg`)
          : Promise.resolve(undefined),
      ]);

    return this.prisma.driver.create({
      data: {
        userId,
        vehicleType: dto.vehicle_type as unknown as VehicleType,
        vehiclePlate: dto.vehicle_plate,
        status: 'pending',
        kycDocument: {
          create: {
            cniRecto,
            cniVerso,
            selfieUrl,
            vehicleRegistration: vehicleReg,
            insuranceUrl,
            vehiclePhotoFront: frontUrl,
            vehiclePhotoRear: rearUrl,
            status: 'pending',
          },
        },
      },
    });
  }

  // ─── Profile ───────────────────────────────────────────────────────────────

  async getProfile(userId: string): Promise<Driver> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: { kycDocument: true },
    });
    if (!driver) throw new NotFoundException('Profil livreur introuvable');
    return driver;
  }

  // ─── Online ────────────────────────────────────────────────────────────────

  async goOnline(userId: string, lat: number, lng: number): Promise<{ status: string }> {
    const driver = await this.requireDriver(userId);
    await Promise.all([
      (this.redis as unknown as GeoRedis).geoadd(`driver:online:${this.city}`, lng, lat, driver.id),
      this.prisma.driver.update({
        where: { id: driver.id },
        data: { isOnline: true, currentLat: lat, currentLng: lng },
      }),
    ]);
    return { status: 'online' };
  }

  // ─── Offline ───────────────────────────────────────────────────────────────

  async goOffline(userId: string): Promise<{ status: string }> {
    const driver = await this.requireDriver(userId);
    await Promise.all([
      (this.redis as unknown as GeoRedis).zrem(`driver:online:${this.city}`, driver.id),
      this.prisma.driver.update({
        where: { id: driver.id },
        data: { isOnline: false },
      }),
    ]);
    return { status: 'offline' };
  }

  // ─── Update Location ───────────────────────────────────────────────────────

  async updateLocation(dto: UpdateLocationDto, userId: string): Promise<{ updated: boolean }> {
    const driver = await this.requireDriver(userId);
    await Promise.all([
      (this.redis as unknown as GeoRedis).geoadd(`driver:online:${this.city}`, dto.lng, dto.lat, driver.id),
      this.prisma.driver.update({
        where: { id: driver.id },
        data: { currentLat: dto.lat, currentLng: dto.lng },
      }),
    ]);
    await this.kafka.publish('driver.location.updated', driver.id, {
      driverId: driver.id,
      orderId: dto.order_id,
      lat: dto.lat,
      lng: dto.lng,
      heading: dto.heading ?? 0,
      speedKmh: dto.speed_kmh ?? 0,
      city: this.city,
      updatedAt: new Date().toISOString(),
    });
    return { updated: true };
  }

  // ─── Accept Mission ────────────────────────────────────────────────────────

  async acceptMission(orderId: string, userId: string): Promise<{ accepted: boolean }> {
    await this.dispatch.acceptMission(orderId, userId);
    return { accepted: true };
  }

  // ─── Reject Mission ────────────────────────────────────────────────────────

  async rejectMission(orderId: string, _dto: RejectMissionDto, userId: string): Promise<{ rejected: boolean }> {
    await this.dispatch.rejectMission(orderId, userId);
    return { rejected: true };
  }

  private async requireDriver(userId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) throw new NotFoundException('Profil livreur introuvable');
    return driver;
  }
}

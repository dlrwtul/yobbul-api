import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DriversService } from './drivers.service';
import { PrismaService } from '@app/prisma';
import { S3UploadService } from './services/s3-upload.service';
import { DispatchService, REDIS_CLIENT } from './services/dispatch.service';
import { KafkaService } from './services/kafka.service';
import { ConfigService } from '@nestjs/config';

const DRIVER_USER_ID = 'user-001';
const DRIVER_ID = 'driver-001';

const mockDriver = {
  id: DRIVER_ID, userId: DRIVER_USER_ID, status: 'active',
  vehicleType: 'moto', vehiclePlate: 'DK-2024', isOnline: false,
  currentLat: null, currentLng: null,
  rating: 4.8, totalDeliveries: 10, commissionRate: 20.0,
};

const mockPrisma = { driver: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() } };
const mockRedis = { geoadd: jest.fn(), zrem: jest.fn() };
const mockS3 = { uploadBase64: jest.fn() };
const mockDispatch = { acceptMission: jest.fn(), rejectMission: jest.fn() };
const mockKafka = { publish: jest.fn() };
const mockConfig = {
  get: jest.fn((k: string, d?: unknown) => k === 'CITY' ? 'dakar' : d),
} as unknown as ConfigService;

async function buildService(): Promise<DriversService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      DriversService,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: REDIS_CLIENT, useValue: mockRedis },
      { provide: S3UploadService, useValue: mockS3 },
      { provide: DispatchService, useValue: mockDispatch },
      { provide: KafkaService, useValue: mockKafka },
      { provide: ConfigService, useValue: mockConfig },
    ],
  }).compile();
  return module.get<DriversService>(DriversService);
}

describe('DriversService', () => {
  let service: DriversService;

  beforeEach(async () => {
    jest.resetAllMocks();
    // Restore mocks BEFORE building service (constructor reads mockConfig.get)
    mockPrisma.driver.findUnique.mockResolvedValue(mockDriver);
    mockPrisma.driver.create.mockResolvedValue(mockDriver);
    mockPrisma.driver.update.mockResolvedValue(mockDriver);
    mockRedis.geoadd.mockResolvedValue(1);
    mockRedis.zrem.mockResolvedValue(1);
    mockS3.uploadBase64.mockResolvedValue('https://cdn.test/photo.jpg');
    mockDispatch.acceptMission.mockResolvedValue(undefined);
    mockDispatch.rejectMission.mockResolvedValue(undefined);
    mockKafka.publish.mockResolvedValue(undefined);
    (mockConfig.get as jest.Mock).mockImplementation(
      (k: string, d?: unknown) => k === 'CITY' ? 'dakar' : d,
    );
    service = await buildService();
  });

  it('should be defined', () => expect(service).toBeDefined());

  describe('register()', () => {
    const dto = {
      vehicle_type: 'moto' as never,
      cni_recto: 'base64recto', cni_verso: 'base64verso', selfie: 'base64selfie',
    };

    it('crée le driver avec KYC docs uploadés sur S3', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce(null);
      const result = await service.register(dto, DRIVER_USER_ID);
      expect(mockS3.uploadBase64).toHaveBeenCalledTimes(3);
      expect(mockPrisma.driver.create).toHaveBeenCalled();
      expect(result.id).toBe(DRIVER_ID);
    });

    it('lève ConflictException si driver existe déjà', async () => {
      await expect(service.register(dto, DRIVER_USER_ID)).rejects.toThrow(ConflictException);
    });

    it('upload les docs optionnels si fournis', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce(null);
      await service.register({ ...dto, vehicle_registration: 'b64reg', insurance: 'b64ins' }, DRIVER_USER_ID);
      expect(mockS3.uploadBase64).toHaveBeenCalledTimes(5);
    });
  });

  describe('getProfile()', () => {
    it('retourne le profil avec kycDocument', async () => {
      const profile = await service.getProfile(DRIVER_USER_ID);
      expect(profile.id).toBe(DRIVER_ID);
    });

    it('lève NotFoundException si inexistant', async () => {
      mockPrisma.driver.findUnique.mockResolvedValueOnce(null);
      await expect(service.getProfile('unknown')).rejects.toThrow(NotFoundException);
    });
  });

  describe('goOnline()', () => {
    it('enregistre dans Redis GeoSet et passe isOnline=true', async () => {
      const result = await service.goOnline(DRIVER_USER_ID, 14.69, -17.44);
      expect(mockRedis.geoadd).toHaveBeenCalledWith('driver:online:dakar', -17.44, 14.69, DRIVER_ID);
      expect(mockPrisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ isOnline: true }) }),
      );
      expect(result.status).toBe('online');
    });
  });

  describe('goOffline()', () => {
    it('retire du GeoSet et passe isOnline=false', async () => {
      const result = await service.goOffline(DRIVER_USER_ID);
      expect(mockRedis.zrem).toHaveBeenCalledWith('driver:online:dakar', DRIVER_ID);
      expect(result.status).toBe('offline');
    });
  });

  describe('updateLocation()', () => {
    it('met à jour Redis, DB et publie Kafka', async () => {
      const result = await service.updateLocation(
        { lat: 14.69, lng: -17.44, heading: 90, speed_kmh: 35 },
        DRIVER_USER_ID,
      );
      expect(mockRedis.geoadd).toHaveBeenCalled();
      expect(mockPrisma.driver.update).toHaveBeenCalled();
      expect(mockKafka.publish).toHaveBeenCalledWith(
        'driver.location.updated', DRIVER_ID, expect.any(Object),
      );
      expect(result.updated).toBe(true);
    });
  });

  describe('acceptMission()', () => {
    it('délègue à DispatchService', async () => {
      const result = await service.acceptMission('order-1', DRIVER_USER_ID);
      expect(mockDispatch.acceptMission).toHaveBeenCalledWith('order-1', DRIVER_USER_ID);
      expect(result.accepted).toBe(true);
    });
  });

  describe('rejectMission()', () => {
    it('délègue à DispatchService', async () => {
      const result = await service.rejectMission('order-1', { reason: 'Trop loin' }, DRIVER_USER_ID);
      expect(mockDispatch.rejectMission).toHaveBeenCalledWith('order-1', DRIVER_USER_ID);
      expect(result.rejected).toBe(true);
    });
  });
});

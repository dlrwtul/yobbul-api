import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';

export enum VehicleTypeDto {
  MOTO = 'moto',
  BICYCLE = 'bicycle',
  CAR = 'car',
  TRICYCLE = 'tricycle',
}

export class RegisterDriverDto {
  @IsEnum(VehicleTypeDto)
  vehicle_type: VehicleTypeDto;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9-]{4,15}$/, { message: 'Immatriculation invalide' })
  vehicle_plate?: string;

  @IsString()
  cni_recto: string; // base64

  @IsString()
  cni_verso: string; // base64

  @IsString()
  selfie: string; // base64

  @IsOptional()
  @IsString()
  vehicle_registration?: string; // base64

  @IsOptional()
  @IsString()
  insurance?: string; // base64

  @IsOptional()
  @IsString()
  vehicle_photo_front?: string; // base64

  @IsOptional()
  @IsString()
  vehicle_photo_rear?: string; // base64
}

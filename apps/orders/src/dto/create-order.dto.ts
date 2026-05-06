import { IsEnum, IsOptional, IsString, IsBase64, ValidateNested, Matches } from 'class-validator';
import { Type } from 'class-transformer';
import { LocationDto } from './location.dto';
import { VehicleTypeDto, PackageTypeDto, WeightRangeDto } from './estimate-order.dto';

export enum PaymentMethodDto {
  WAVE = 'wave',
  ORANGE_MONEY = 'orange_money',
  CARD = 'card',
  CASH = 'cash',
  CREDITS = 'credits',
}

export class CreateOrderDto {
  @ValidateNested()
  @Type(() => LocationDto)
  pickup: LocationDto;

  @ValidateNested()
  @Type(() => LocationDto)
  dropoff: LocationDto;

  @IsEnum(VehicleTypeDto)
  vehicle_type: VehicleTypeDto;

  @IsEnum(PackageTypeDto)
  package_type: PackageTypeDto;

  @IsEnum(WeightRangeDto)
  weight_range: WeightRangeDto;

  @IsEnum(PaymentMethodDto)
  payment_method: PaymentMethodDto;

  @IsOptional()
  @IsString()
  special_instructions?: string;

  @IsOptional()
  @IsString()
  package_photo?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{3,20}$/, { message: 'Code promo invalide' })
  promo_code?: string;

  @IsOptional()
  @IsString()
  recipient_phone?: string;
}

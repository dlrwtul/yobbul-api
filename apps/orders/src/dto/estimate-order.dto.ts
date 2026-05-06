import { IsEnum, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LocationDto } from './location.dto';

export enum VehicleTypeDto {
  MOTO = 'moto',
  BICYCLE = 'bicycle',
  CAR = 'car',
  TRICYCLE = 'tricycle',
}

export enum PackageTypeDto {
  STANDARD = 'standard',
  FRAGILE = 'fragile',
  FOOD = 'food',
  DOCUMENT = 'document',
  LIQUID = 'liquid',
}

export enum WeightRangeDto {
  LT1 = 'lt1',
  LT1TO5 = 'lt1to5',
  LT5TO15 = 'lt5to15',
  GT15 = 'gt15',
}

export class EstimateOrderDto {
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
}

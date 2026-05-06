import { IsEnum, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export enum BulkTargetDto {
  ALL_CLIENTS = 'all_clients',
  ALL_DRIVERS = 'all_drivers',
  SEGMENT = 'segment',
}

export class BulkPushDto {
  @IsEnum(BulkTargetDto)
  target: BulkTargetDto;

  @IsString()
  @MaxLength(80)
  title: string;

  @IsString()
  @MaxLength(200)
  body: string;

  @IsOptional()
  @IsObject()
  data?: Record<string, string>;

  // For target='segment': explicit list of userIds
  @IsOptional()
  user_ids?: string[];
}

import { IsString, IsNotEmpty, IsObject, IsOptional } from 'class-validator';

export class WaveWebhookDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsObject()
  data: any;

  @IsOptional()
  @IsString()
  signature?: string;
}

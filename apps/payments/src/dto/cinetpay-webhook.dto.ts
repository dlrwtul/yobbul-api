import { IsString, IsNotEmpty, IsObject, IsOptional } from 'class-validator';

export class CinetPayWebhookDto {
  @IsString()
  @IsNotEmpty()
  cpm_trans_id: string;

  @IsString()
  @IsNotEmpty()
  cpm_result: string;

  @IsString()
  @IsNotEmpty()
  cpm_trans_status: string;

  @IsObject()
  @IsOptional()
  webhook_data?: any;
}

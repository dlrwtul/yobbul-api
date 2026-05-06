import { IsString, IsNotEmpty, IsArray, IsOptional } from 'class-validator';

export class CreateRoomDto {
  @IsString()
  @IsNotEmpty()
  order_id!: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  participants?: string[];
}

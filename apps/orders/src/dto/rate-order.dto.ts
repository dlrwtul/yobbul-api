import { IsInt, IsOptional, IsString, IsArray, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class RateOrderDto {
  @IsInt()
  @Type(() => Number)
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

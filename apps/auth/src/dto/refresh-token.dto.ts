import { IsString, IsUUID } from 'class-validator';

export class RefreshTokenDto {
  @IsString()
  @IsUUID('4')
  refresh_token: string;
}

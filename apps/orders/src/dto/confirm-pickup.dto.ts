import { IsString, Length, Matches } from 'class-validator';

export class ConfirmPickupDto {
  @IsString()
  @Length(4, 4)
  @Matches(/^\d{4}$/, { message: 'pickup_code doit être 4 chiffres' })
  pickup_code: string;

  @IsString()
  @Matches(/^[A-Za-z0-9+/]+=*$/, { message: 'package_photo doit être en base64' })
  package_photo: string;
}

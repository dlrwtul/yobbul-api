import { IsString, Length, Matches } from 'class-validator';

export class ConfirmDeliveryDto {
  @IsString()
  @Length(4, 4)
  @Matches(/^\d{4}$/, { message: 'delivery_code doit être 4 chiffres' })
  delivery_code: string;

  @IsString()
  @Matches(/^[A-Za-z0-9+/]+=*$/, { message: 'proof_photo doit être en base64' })
  proof_photo: string;
}

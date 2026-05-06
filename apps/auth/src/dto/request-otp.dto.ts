import { IsString, Matches } from 'class-validator';

export class RequestOtpDto {
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'phone doit être au format E.164 (ex: +221771234567)',
  })
  phone: string;
}

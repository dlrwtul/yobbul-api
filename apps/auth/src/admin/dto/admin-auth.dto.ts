import { IsEmail, IsString, MinLength, MaxLength, IsNotEmpty } from 'class-validator';

export class AdminLoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class AdminTotpVerifyDto {
  @IsString()
  @MinLength(6)
  @MaxLength(8)
  code!: string;
}

export class AdminTotpConfirmDto {
  @IsString()
  @MinLength(6)
  @MaxLength(6)
  code1!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(6)
  code2!: string;
}

export class AdminForgotPasswordDto {
  @IsEmail()
  email!: string;
}

export class AdminSetPasswordDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { JwtVerifyGuard } from '../guards/jwt-verify.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        publicKey: Buffer.from(
          config.get<string>('JWT_PUBLIC_KEY_BASE64', ''),
          'base64',
        ).toString('utf-8'),
        verifyOptions: { algorithms: ['RS256'] },
      }),
    }),
  ],
  providers: [JwtVerifyGuard],
  exports: [JwtVerifyGuard, JwtModule],
})
export class JwtVerifyModule {}

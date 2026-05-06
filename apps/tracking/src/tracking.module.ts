import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { HealthModule, JwtVerifyModule } from '@app/common';

import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';
import { TrackingGateway } from './gateway/tracking.gateway';
import { InfluxLogService } from './services/influx-log.service';
import { KafkaConsumerService } from './services/kafka-consumer.service';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({ isGlobal: true }),
    // JWT for signing share tokens (private key) and Gateway auth (public key)
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        privateKey: Buffer.from(
          config.get<string>('JWT_PRIVATE_KEY_BASE64', ''),
          'base64',
        ).toString('utf-8'),
        publicKey: Buffer.from(
          config.get<string>('JWT_PUBLIC_KEY_BASE64', ''),
          'base64',
        ).toString('utf-8'),
        signOptions: {
          algorithm: 'RS256',
          expiresIn: config.get<string>('JWT_EXPIRES_IN', '1h'),
        },
        verifyOptions: { algorithms: ['RS256'] },
      }),
    }),
    JwtVerifyModule,
  ],
  controllers: [TrackingController],
  providers: [
    TrackingService,
    TrackingGateway,
    InfluxLogService,
    KafkaConsumerService,
  ],
})
export class TrackingModule {}

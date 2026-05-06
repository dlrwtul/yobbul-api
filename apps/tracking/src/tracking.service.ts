import { Injectable, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TrackingGateway } from './gateway/tracking.gateway';
import { KafkaConsumerService } from './services/kafka-consumer.service';
import type { JwtPayload } from '@app/common';

export interface ShareToken {
  token: string;
  expires_in: number;
  tracking_url: string;
}

@Injectable()
export class TrackingService implements OnModuleInit {
  constructor(
    private readonly jwt: JwtService,
    private readonly gateway: TrackingGateway,
    private readonly kafkaConsumer: KafkaConsumerService,
  ) {}

  onModuleInit(): void {
    this.kafkaConsumer.setBroadcastFn(
      (orderId, status, message) => this.gateway.broadcastOrderStatus(orderId, status, message),
    );
  }

  generateShareToken(orderId: string): ShareToken {
    const payload: JwtPayload & { order_id: string; type: string } = {
      sub: 'public',
      phone: '',
      roles: ['public'],
      order_id: orderId,
      type: 'share_token',
    };

    const token = this.jwt.sign(payload, { expiresIn: '1h' });

    return {
      token,
      expires_in: 3600,
      tracking_url: `/tracking/${orderId}?token=${token}`,
    };
  }
}

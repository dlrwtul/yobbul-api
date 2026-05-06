import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

@Injectable()
export class SmsChannel {
  private readonly logger = new Logger(SmsChannel.name);
  private readonly isProduction: boolean;

  constructor(private readonly config: ConfigService) {
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
  }

  async send(phone: string, message: string): Promise<void> {
    if (!this.isProduction) {
      this.logger.log(`[DEV] SMS → ${phone}: ${message}`);
      return;
    }
    await this.sendViaAfricasTalking(phone, message);
  }

  private async sendViaAfricasTalking(phone: string, message: string): Promise<void> {
    const apiKey = this.config.getOrThrow<string>('AT_API_KEY');
    const username = this.config.getOrThrow<string>('AT_USERNAME');
    const senderId = this.config.get<string>('AT_SENDER_ID', 'Yobbul');

    await axios.post(
      'https://api.africastalking.com/version1/messaging',
      new URLSearchParams({ username, to: phone, message, from: senderId }).toString(),
      {
        headers: { apiKey, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        timeout: 10_000,
      },
    );
  }
}

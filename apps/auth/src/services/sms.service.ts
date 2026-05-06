import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly isProduction: boolean;

  constructor(private readonly config: ConfigService) {
    this.isProduction = this.config.get<string>('NODE_ENV') === 'production';
  }

  async sendOtp(phone: string, code: string): Promise<void> {
    if (!this.isProduction) {
      this.logger.log(`[DEV] OTP pour ${phone} → ${code}`);
      return;
    }
    await this.sendViaAfricasTalking(phone, code);
  }

  private async sendViaAfricasTalking(phone: string, code: string): Promise<void> {
    const apiKey = this.config.getOrThrow<string>('AT_API_KEY');
    const username = this.config.getOrThrow<string>('AT_USERNAME');
    const senderId = this.config.get<string>('AT_SENDER_ID', 'Yobbul');

    await axios.post(
      'https://api.africastalking.com/version1/messaging',
      new URLSearchParams({
        username,
        to: phone,
        message: `Votre code Yobbul : ${code}. Valable 5 minutes. Ne le partagez pas.`,
        from: senderId,
      }).toString(),
      {
        headers: {
          apiKey,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        timeout: 10_000,
      },
    );
  }
}

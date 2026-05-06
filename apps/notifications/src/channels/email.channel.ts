import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class EmailChannel {
  private readonly logger = new Logger(EmailChannel.name);
  private readonly transporter: nodemailer.Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.from = config.get<string>('SMTP_FROM', 'noreply@yobbul.sn');
    const isProd = config.get<string>('NODE_ENV') === 'production';

    if (isProd) {
      this.transporter = nodemailer.createTransport({
        host: config.getOrThrow<string>('SMTP_HOST'),
        port: config.get<number>('SMTP_PORT', 465),
        secure: true,
        auth: {
          user: config.getOrThrow<string>('SMTP_USER'),
          pass: config.getOrThrow<string>('SMTP_PASS'),
        },
      });
    } else {
      // MailHog in dev/test
      this.transporter = nodemailer.createTransport({
        host: config.get<string>('SMTP_HOST', 'localhost'),
        port: config.get<number>('SMTP_PORT', 1025),
        ignoreTLS: true,
      });
    }
  }

  async send(to: string, subject: string, html: string): Promise<void> {
    try {
      await this.transporter.sendMail({ from: this.from, to, subject, html });
    } catch (err) {
      this.logger.error(`Email failed to ${to}: ${(err as Error).message}`);
    }
  }
}

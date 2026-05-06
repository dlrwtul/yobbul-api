import { Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import { randomBytes } from 'crypto';

authenticator.options = { window: 1 };

@Injectable()
export class AdminTotpService {
  generateSecret(): string {
    return authenticator.generateSecret(20);
  }

  generateUri(email: string, secret: string): string {
    return authenticator.keyuri(email, 'Yobbul Admin', secret);
  }

  verify(token: string, secret: string): boolean {
    return authenticator.verify({ token, secret });
  }

  generateBackupCodes(count = 8): string[] {
    return Array.from({ length: count }, () =>
      randomBytes(4).toString('hex').toUpperCase(),
    );
  }

  isBackupCode(code: string, codes: string[]): { valid: boolean; remaining: string[] } {
    const normalized = code.toUpperCase().replace(/-/g, '');
    const idx = codes.indexOf(normalized);
    if (idx === -1) return { valid: false, remaining: codes };
    const remaining = [...codes];
    remaining.splice(idx, 1);
    return { valid: true, remaining };
  }
}

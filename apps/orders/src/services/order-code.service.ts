import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class OrderCodeService {
  private readonly SALT_ROUNDS = 10;

  generate(): string {
    return String(randomInt(1000, 9999));
  }

  async hash(code: string): Promise<string> {
    return bcrypt.hash(code, this.SALT_ROUNDS);
  }

  async verify(code: string, hash: string): Promise<boolean> {
    return bcrypt.compare(code, hash);
  }
}

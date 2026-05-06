import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const FIREBASE_MESSAGING = 'FIREBASE_MESSAGING';

export interface PushMessage {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface FirebaseMessaging {
  send(message: { token: string; notification: { title: string; body: string }; data?: Record<string, string> }): Promise<string>;
}

@Injectable()
export class PushChannel {
  private readonly logger = new Logger(PushChannel.name);
  private readonly isDev: boolean;
  private readonly retries: number;
  private readonly retryDelayMs: number;

  constructor(
    private readonly config: ConfigService,
    private readonly messaging: FirebaseMessaging | null,
  ) {
    this.isDev = messaging === null;
    this.retries = 3;
    this.retryDelayMs = 1000;
  }

  async send(msg: PushMessage): Promise<boolean> {
    if (this.isDev || !this.messaging) {
      this.logger.log(
        `[DEV] FCM → token=${msg.token.slice(0, 12)}… title="${msg.title}" body="${msg.body}"`,
      );
      return true;
    }

    let attempt = 0;
    let lastError: Error | null = null;

    while (attempt < this.retries) {
      try {
        await this.messaging.send({
          token: msg.token,
          notification: { title: msg.title, body: msg.body },
          ...(msg.data ? { data: msg.data } : {}),
        });
        return true;
      } catch (err) {
        lastError = err as Error;
        attempt++;
        if (attempt < this.retries) {
          const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
          this.logger.warn(`FCM attempt ${attempt} failed, retry in ${delay}ms: ${lastError.message}`);
          await this.sleep(delay);
        }
      }
    }

    this.logger.error(
      `FCM failed after ${this.retries} attempts for token=${msg.token.slice(0, 12)}…: ${lastError?.message}`,
    );
    return false;
  }

  async sendBulk(messages: PushMessage[]): Promise<number> {
    let sent = 0;
    await Promise.all(
      messages.map(async (msg) => {
        const ok = await this.send(msg);
        if (ok) sent++;
      }),
    );
    return sent;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// Factory to create FirebaseMessaging from config (returns null in dev/test)
export function createFirebaseMessaging(config: ConfigService): FirebaseMessaging | null {
  if (config.get<string>('NODE_ENV') !== 'production') return null;

  const serviceAccountKey = config.get<string>('FIREBASE_SERVICE_ACCOUNT_KEY', '');
  if (!serviceAccountKey) return null;

  try {
    // Lazy-import to avoid loading firebase-admin in test/dev
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    const admin = require('firebase-admin');
    const serviceAccount = JSON.parse(
      Buffer.from(serviceAccountKey, 'base64').toString('utf-8'),
    ) as Record<string, unknown>;

    const app = admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    return admin.messaging(app) as FirebaseMessaging;
  } catch (err) {
    const logger = new Logger('PushChannel');
    logger.error('Firebase init failed', (err as Error).message);
    return null;
  }
}

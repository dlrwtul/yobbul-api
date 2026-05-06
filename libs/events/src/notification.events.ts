export type NotificationChannel = 'push' | 'sms' | 'email';

export interface NotificationSendEvent {
  userId: string;
  channel: NotificationChannel;
  title?: string;
  body: string;
  data?: Record<string, string>;
  sentAt: string;
}

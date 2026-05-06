export interface PaymentCompletedEvent {
  paymentId: string;
  orderId: string;
  clientId: string;
  amount: number;
  method: string;
  completedAt: string;
}

export interface PaymentFailedEvent {
  paymentId: string;
  orderId: string;
  reason: string;
  failedAt: string;
}

export interface PaymentRefundedEvent {
  paymentId: string;
  orderId: string;
  clientId: string;
  amount: number;
  refundedAt: string;
}

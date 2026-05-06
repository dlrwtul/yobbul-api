export interface OrderCreatedEvent {
  orderId: string;
  clientId: string;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  packageType: string;
  finalPrice: number;
  paymentMethod: string;
  createdAt: string;
}

export interface OrderAssignedEvent {
  orderId: string;
  driverId: string;
  assignedAt: string;
}

export interface OrderCollectedEvent {
  orderId: string;
  driverId: string;
  photoUrl: string;
  collectedAt: string;
}

export interface OrderDeliveredEvent {
  orderId: string;
  driverId: string;
  clientId: string;
  proofPhotoUrl: string;
  deliveredAt: string;
}

export interface OrderCancelledEvent {
  orderId: string;
  cancelledBy: 'client' | 'driver' | 'system';
  reason: string;
  cancelledAt: string;
}

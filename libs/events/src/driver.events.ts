export interface DriverLocationUpdatedEvent {
  driverId: string;
  orderId?: string;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  city: string;
  updatedAt: string;
}

export interface DriverPayoutSentEvent {
  driverId: string;
  userId: string;
  amount: number;
  currency: string;
  sentAt: string;
}

export interface DriverStatusChangedEvent {
  driverId: string;
  previousStatus: string;
  newStatus: string;
  changedAt: string;
}

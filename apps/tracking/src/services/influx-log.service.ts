import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface LocationPoint {
  driver_id: string;
  order_id?: string;
  lat: number;
  lng: number;
  speed_kmh: number;
  heading: number;
}

@Injectable()
export class InfluxLogService {
  private readonly logger = new Logger(InfluxLogService.name);
  private readonly isDev: boolean;

  constructor(config: ConfigService) {
    this.isDev = config.get<string>('NODE_ENV') !== 'production';
  }

  async logLocation(point: LocationPoint): Promise<void> {
    if (this.isDev) {
      this.logger.debug(
        `[InfluxDB] driver=${point.driver_id} order=${point.order_id ?? '-'} ` +
        `lat=${point.lat} lng=${point.lng} speed=${point.speed_kmh} heading=${point.heading}`,
      );
      return;
    }

    // Production: write to InfluxDB via HTTP API
    // Placeholder for real InfluxDB write client integration
    this.logger.log(`[InfluxDB] Write location for driver ${point.driver_id}`);
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

export interface PriceEstimate {
  base_price: number;
  surge_multiplier: number;
  final_price: number;
  eta_min: number;
  eta_max: number;
  distance_km: number;
  from_ai: boolean;
}

interface AiPriceResponse {
  base: number;
  surge: number;
  final: number;
  multiplier: number;
}

interface AiEtaResponse {
  eta_min: number;
  eta_max: number;
  eta_seconds: number;
  confidence: number;
}

export interface PricingParams {
  pickup_lat: number;
  pickup_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  package_type: string;
  vehicle_type: string;
  weight_range: string;
}

@Injectable()
export class AiPricingService {
  private readonly logger = new Logger(AiPricingService.name);
  private readonly aiUrl: string;
  private readonly timeoutMs = 3000;

  constructor(config: ConfigService) {
    this.aiUrl = config.get<string>('AI_SERVICE_URL', 'http://localhost:3007');
  }

  async estimate(params: PricingParams): Promise<PriceEstimate> {
    const distanceKm = this.haversineKm(
      params.pickup_lat, params.pickup_lng,
      params.dropoff_lat, params.dropoff_lng,
    );

    try {
      const [priceRes, etaRes] = await Promise.all([
        axios.post<AiPriceResponse>(
          `${this.aiUrl}/ai/calculate-price`,
          {
            distance_m: distanceKm * 1000,
            package_type: params.package_type,
            timestamp: new Date().toISOString(),
            city: 'dakar',
          },
          { timeout: this.timeoutMs },
        ),
        axios.post<AiEtaResponse>(
          `${this.aiUrl}/ai/estimate-eta`,
          {
            distance_m: distanceKm * 1000,
            vehicle_type: params.vehicle_type,
            timestamp: new Date().toISOString(),
          },
          { timeout: this.timeoutMs },
        ),
      ]);

      return {
        base_price: Math.round(priceRes.data.base),
        surge_multiplier: priceRes.data.multiplier,
        final_price: Math.round(priceRes.data.final),
        eta_min: etaRes.data.eta_min,
        eta_max: etaRes.data.eta_max,
        distance_km: Math.round(distanceKm * 100) / 100,
        from_ai: true,
      };
    } catch (err) {
      this.logger.warn('AI service unavailable, using fallback pricing', (err as Error).message);
      return this.fallback(distanceKm, params.package_type);
    }
  }

  fallback(distanceKm: number, packageType: string): PriceEstimate {
    const surcharge = this.packageSurcharge(packageType);
    const base = Math.max(1500, Math.ceil(distanceKm * 250));
    const final = Math.round(base * surcharge);
    const etaMin = Math.ceil(distanceKm * 2.5);
    const etaMax = Math.ceil(distanceKm * 3.5);

    return {
      base_price: base,
      surge_multiplier: 1.0,
      final_price: final,
      eta_min: etaMin,
      eta_max: etaMax,
      distance_km: Math.round(distanceKm * 100) / 100,
      from_ai: false,
    };
  }

  private packageSurcharge(type: string): number {
    const surcharges: Record<string, number> = {
      fragile: 1.15,
      food: 1.10,
      liquid: 1.05,
    };
    return surcharges[type] ?? 1.0;
  }

  haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371;
    const dLat = this.toRad(lat2 - lat1);
    const dLng = this.toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(this.toRad(lat1)) * Math.cos(this.toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private toRad(deg: number): number {
    return (deg * Math.PI) / 180;
  }
}

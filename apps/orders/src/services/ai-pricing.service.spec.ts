import { AiPricingService } from './ai-pricing.service';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

const mockConfig = {
  get: jest.fn((key: string, def?: unknown) => {
    if (key === 'AI_SERVICE_URL') return 'http://localhost:3007';
    return def;
  }),
} as unknown as ConfigService;

describe('AiPricingService', () => {
  let service: AiPricingService;

  beforeEach(() => {
    service = new AiPricingService(mockConfig);
    jest.clearAllMocks();
  });

  describe('haversineKm()', () => {
    it('calcule la distance Plateau → Keur Massar (~15 km)', () => {
      const dist = service.haversineKm(14.6928, -17.4467, 14.7706, -17.3272);
      expect(dist).toBeGreaterThan(8);
      expect(dist).toBeLessThan(20);
    });

    it('retourne 0 pour deux points identiques', () => {
      expect(service.haversineKm(14.69, -17.44, 14.69, -17.44)).toBeCloseTo(0, 3);
    });
  });

  describe('fallback()', () => {
    it('applique le tarif minimum de 1500 FCFA pour courte distance', () => {
      const res = service.fallback(0.5, 'standard');
      expect(res.base_price).toBe(1500);
      expect(res.from_ai).toBe(false);
    });

    it('calcule le prix proportionnellement à la distance', () => {
      const res = service.fallback(10, 'standard');
      expect(res.base_price).toBe(2500); // 10 * 250
      expect(res.eta_min).toBeGreaterThan(0);
    });

    it('applique une majoration pour les colis fragiles', () => {
      const standard = service.fallback(10, 'standard');
      const fragile = service.fallback(10, 'fragile');
      expect(fragile.final_price).toBeGreaterThan(standard.final_price);
    });

    it('applique une majoration pour la nourriture', () => {
      const res = service.fallback(8, 'food');
      expect(res.final_price).toBeGreaterThan(res.base_price);
    });
  });

  describe('estimate()', () => {
    const params = {
      pickup_lat: 14.6928, pickup_lng: -17.4467,
      dropoff_lat: 14.7706, dropoff_lng: -17.3272,
      package_type: 'standard', vehicle_type: 'moto', weight_range: 'lt1to5',
    };

    it('retourne les données IA quand le service répond', async () => {
      (mockedAxios.post as jest.Mock)
        .mockResolvedValueOnce({ data: { base: 2500, surge: 1.0, final: 2500, multiplier: 1.0 } })
        .mockResolvedValueOnce({ data: { eta_min: 18, eta_max: 25, eta_seconds: 1200, confidence: 0.9 } });

      const res = await service.estimate(params);
      expect(res.from_ai).toBe(true);
      expect(res.base_price).toBe(2500);
      expect(res.eta_min).toBe(18);
    });

    it('retourne le fallback quand l\'IA est indisponible', async () => {
      (mockedAxios.post as jest.Mock).mockRejectedValue(new Error('Connection refused'));

      const res = await service.estimate(params);
      expect(res.from_ai).toBe(false);
      expect(res.base_price).toBeGreaterThanOrEqual(1500);
    });
  });
});

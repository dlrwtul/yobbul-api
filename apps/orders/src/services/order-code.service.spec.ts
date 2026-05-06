import { OrderCodeService } from './order-code.service';

describe('OrderCodeService', () => {
  let service: OrderCodeService;

  beforeEach(() => {
    service = new OrderCodeService();
  });

  describe('generate()', () => {
    it('retourne un code à 4 chiffres entre 1000 et 9999', () => {
      for (let i = 0; i < 20; i++) {
        const code = service.generate();
        expect(code).toMatch(/^\d{4}$/);
        expect(parseInt(code)).toBeGreaterThanOrEqual(1000);
        expect(parseInt(code)).toBeLessThanOrEqual(9999);
      }
    });
  });

  describe('hash() / verify()', () => {
    it('hash puis vérifie un code correct', async () => {
      const code = '1234';
      const hashed = await service.hash(code);
      expect(hashed).not.toBe(code);
      expect(hashed.startsWith('$2')).toBe(true);
      const valid = await service.verify(code, hashed);
      expect(valid).toBe(true);
    });

    it('rejette un code incorrect', async () => {
      const hashed = await service.hash('4321');
      const valid = await service.verify('9999', hashed);
      expect(valid).toBe(false);
    });
  });
});

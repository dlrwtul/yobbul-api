import { InfluxLogService } from './influx-log.service';
import { ConfigService } from '@nestjs/config';

const makeConfig = (nodeEnv: string) =>
  ({ get: jest.fn((k: string, d?: unknown) => k === 'NODE_ENV' ? nodeEnv : d) } as unknown as ConfigService);

describe('InfluxLogService', () => {
  it('log en dev sans erreur', async () => {
    const svc = new InfluxLogService(makeConfig('development'));
    await expect(svc.logLocation({
      driver_id: 'd-1', order_id: 'o-1',
      lat: 14.69, lng: -17.44, speed_kmh: 30, heading: 90,
    })).resolves.toBeUndefined();
  });

  it('log en prod sans erreur', async () => {
    const svc = new InfluxLogService(makeConfig('production'));
    await expect(svc.logLocation({
      driver_id: 'd-2', lat: 14.69, lng: -17.44, speed_kmh: 0, heading: 0,
    })).resolves.toBeUndefined();
  });
});

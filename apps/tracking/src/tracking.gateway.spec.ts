import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { generateKeyPairSync, randomUUID } from 'crypto';
import { io, Socket } from 'socket.io-client';
import { TrackingGateway } from './gateway/tracking.gateway';
import { InfluxLogService } from './services/influx-log.service';
import { ConfigService } from '@nestjs/config';

// ─── RSA keys ─────────────────────────────────────────────────────────────────
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const mockInflux = { logLocation: jest.fn().mockResolvedValue(undefined) };

const mockConfig = {
  get: jest.fn((key: string, def?: unknown) => {
    if (key === 'NODE_ENV') return 'test';
    return def;
  }),
} as unknown as ConfigService;

function wsUrl(port: number): string {
  return `http://localhost:${port}/tracking`;
}

async function buildApp(): Promise<{ app: INestApplication; jwt: JwtService; port: number }> {
  const module = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        privateKey,
        publicKey,
        signOptions: { algorithm: 'RS256', expiresIn: '1h' },
        verifyOptions: { algorithms: ['RS256'] },
      }),
    ],
    providers: [
      TrackingGateway,
      { provide: InfluxLogService, useValue: mockInflux },
    ],
  }).compile();

  const jwt = module.get<JwtService>(JwtService);
  const app = module.createNestApplication();
  await app.init();

  // Start on random port
  const server = app.getHttpServer() as { listen: (cb: (err?: Error) => void) => void; address: () => { port: number } };
  await new Promise<void>((resolve, reject) =>
    server.listen((err?: Error) => (err ? reject(err) : resolve())),
  );
  const port = (server.address()).port;

  return { app, jwt, port };
}

function makeToken(jwt: JwtService, sub: string, roles: string[]): string {
  return jwt.sign({ sub, phone: '+221771234567', roles, jti: randomUUID() });
}

function connectClient(port: number, token?: string): Socket {
  return io(wsUrl(port), {
    transports: ['websocket'],
    auth: token ? { token } : {},
    autoConnect: true,
  });
}

function waitFor(socket: Socket, event: string, timeoutMs = 3000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for "${event}"`)), timeoutMs);
    socket.once(event, (data: unknown) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe('TrackingGateway — WebSocket Integration', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let port: number;

  beforeAll(async () => {
    ({ app, jwt, port } = await buildApp());
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => jest.clearAllMocks());

  // ── Connexion ────────────────────────────────────────────────────────────────

  describe('Connexion', () => {
    it('rejette une connexion sans JWT', async () => {
      const client = connectClient(port);

      const errorData = await waitFor(client, 'error') as { message: string };
      expect(errorData.message).toContain('Authentication');
      client.disconnect();
    });

    it('rejette un JWT invalide', async () => {
      const client = connectClient(port, 'invalid.token.here');
      const errorData = await waitFor(client, 'error') as { message: string };
      expect(errorData.message).toContain('Invalid');
      client.disconnect();
    });

    it('accepte une connexion avec JWT valide', async () => {
      const token = makeToken(jwt, 'client-001', ['client']);
      const client = connectClient(port, token);

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Connection timeout')), 3000);
        client.on('connect', () => { clearTimeout(timer); resolve(); });
        client.on('connect_error', reject);
      });

      expect(client.connected).toBe(true);
      client.disconnect();
    });
  });

  // ── join:order / leave:order ─────────────────────────────────────────────────

  describe('join:order / leave:order', () => {
    it('join:order → reçoit confirmation "joined"', async () => {
      const token = makeToken(jwt, 'client-join', ['client']);
      const client = connectClient(port, token);

      await waitFor(client, 'connect');
      client.emit('join:order', { order_id: 'order-abc' });
      const data = await waitFor(client, 'joined') as { order_id: string };
      expect(data.order_id).toBe('order-abc');
      client.disconnect();
    });

    it('leave:order → quitte la room sans erreur', async () => {
      const token = makeToken(jwt, 'client-leave', ['client']);
      const client = connectClient(port, token);

      await waitFor(client, 'connect');
      client.emit('join:order', { order_id: 'order-xyz' });
      await waitFor(client, 'joined');
      // No error expected on leave
      client.emit('leave:order', { order_id: 'order-xyz' });
      await new Promise((r) => setTimeout(r, 100));
      expect(client.connected).toBe(true);
      client.disconnect();
    });
  });

  // ── driver:update-location ───────────────────────────────────────────────────

  describe('driver:update-location', () => {
    it('broadcast aux clients de la room', async () => {
      const ORDER_ID = `order-${randomUUID()}`;

      const driverToken = makeToken(jwt, 'driver-001', ['driver']);
      const clientToken = makeToken(jwt, 'client-001', ['client']);

      const driverClient = connectClient(port, driverToken);
      const watcherClient = connectClient(port, clientToken);

      await Promise.all([waitFor(driverClient, 'connect'), waitFor(watcherClient, 'connect')]);

      // Watcher joins the order room
      watcherClient.emit('join:order', { order_id: ORDER_ID });
      await waitFor(watcherClient, 'joined');

      // Driver sends location
      const locationPromise = waitFor(watcherClient, 'driver:location') as Promise<{
        lat: number; lng: number; updated_at: string;
      }>;

      driverClient.emit('driver:update-location', {
        lat: 14.6928,
        lng: -17.4467,
        heading: 90,
        speed_kmh: 35,
        order_id: ORDER_ID,
      });

      const location = await locationPromise;
      expect(location.lat).toBe(14.6928);
      expect(location.lng).toBe(-17.4467);
      expect(location).toHaveProperty('updated_at');
      expect(mockInflux.logLocation).toHaveBeenCalled();

      driverClient.disconnect();
      watcherClient.disconnect();
    });

    it('rejette la mise à jour de position d\'un non-livreur', async () => {
      const clientToken = makeToken(jwt, 'client-loc', ['client']);
      const client = connectClient(port, clientToken);
      await waitFor(client, 'connect');

      const errorPromise = waitFor(client, 'exception') as Promise<{ message: string }>;
      client.emit('driver:update-location', {
        lat: 14.69, lng: -17.44, heading: 0, speed_kmh: 0,
      });

      const err = await errorPromise;
      expect(err.message).toContain('livreurs');
      client.disconnect();
    });
  });

  // ── broadcastOrderStatus (appelé par Kafka consumer) ─────────────────────────

  describe('broadcastOrderStatus()', () => {
    it('émet order:status dans la room correspondante', async () => {
      const ORDER_ID = `order-${randomUUID()}`;
      const token = makeToken(jwt, 'client-status', ['client']);
      const client = connectClient(port, token);

      await waitFor(client, 'connect');
      client.emit('join:order', { order_id: ORDER_ID });
      await waitFor(client, 'joined');

      // Simulate Kafka event triggering a broadcast
      const gateway = app.get(TrackingGateway);
      const statusPromise = waitFor(client, 'order:status') as Promise<{
        status: string; message: string;
      }>;
      gateway.broadcastOrderStatus(ORDER_ID, 'assigned', 'Livreur en route');

      const statusData = await statusPromise;
      expect(statusData.status).toBe('assigned');
      expect(statusData.message).toContain('Livreur');
      client.disconnect();
    });

    it('ferme la room 30s après le statut delivered (vérifie que socketsLeave est appelé)', async () => {
      jest.useFakeTimers();
      const ORDER_ID = `order-${randomUUID()}`;
      const gateway = app.get(TrackingGateway);

      // Spy on socketsLeave
      const socketsLeaveSpy = jest.spyOn(gateway.server, 'socketsLeave');

      gateway.broadcastOrderStatus(ORDER_ID, 'delivered', 'Livraison confirmée');
      expect(socketsLeaveSpy).not.toHaveBeenCalled();

      jest.advanceTimersByTime(30_000);
      expect(socketsLeaveSpy).toHaveBeenCalledWith(`order:${ORDER_ID}`);

      jest.useRealTimers();
    });
  });
});

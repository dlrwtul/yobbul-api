import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
  WsException,
} from '@nestjs/websockets';
import { Logger, UseFilters } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import type { JwtPayload } from '@app/common';
import { InfluxLogService } from '../services/influx-log.service';

interface LocationUpdate {
  lat: number;
  lng: number;
  heading: number;
  speed_kmh: number;
  order_id?: string;
}

interface JoinOrderPayload {
  order_id: string;
}

interface AuthenticatedSocket extends Socket {
  user: JwtPayload;
}

@WebSocketGateway({
  namespace: '/tracking',
  cors: { origin: '*', credentials: true },
  transports: ['websocket', 'polling'],
})
export class TrackingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(TrackingGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly influx: InfluxLogService,
  ) {}

  // ── Connection lifecycle ────────────────────────────────────────────────────

  handleConnection(client: Socket): void {
    const token =
      (client.handshake.auth as Record<string, string | undefined>).token ??
      (client.handshake.headers['authorization'] as string | undefined)?.replace('Bearer ', '');

    if (!token) {
      this.logger.warn(`[WS] Connexion refusée — token manquant (${client.id})`);
      client.emit('error', { message: 'Authentication required' });
      client.disconnect(true);
      return;
    }

    try {
      const payload = this.jwt.verify<JwtPayload>(token);
      (client as AuthenticatedSocket).user = payload;
      this.logger.log(`[WS] Connecté: ${payload.sub} (${client.id})`);
    } catch {
      this.logger.warn(`[WS] Token invalide (${client.id})`);
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const user = (client as AuthenticatedSocket).user;
    this.logger.log(`[WS] Déconnecté: ${user?.sub ?? 'unknown'} (${client.id})`);
  }

  // ── Events ──────────────────────────────────────────────────────────────────

  @SubscribeMessage('join:order')
  handleJoinOrder(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: JoinOrderPayload,
  ): void {
    if (!payload?.order_id) {
      throw new WsException('order_id requis');
    }
    const room = `order:${payload.order_id}`;
    void client.join(room);
    this.logger.log(`[WS] ${client.user?.sub} rejoint la room ${room}`);
    client.emit('joined', { order_id: payload.order_id, room });
  }

  @SubscribeMessage('leave:order')
  handleLeaveOrder(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: JoinOrderPayload,
  ): void {
    if (!payload?.order_id) return;
    const room = `order:${payload.order_id}`;
    void client.leave(room);
    this.logger.log(`[WS] ${client.user?.sub} quitte la room ${room}`);
  }

  @SubscribeMessage('driver:update-location')
  async handleDriverLocation(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: LocationUpdate,
  ): Promise<void> {
    if (!client.user?.roles?.includes('driver')) {
      throw new WsException('Seuls les livreurs peuvent envoyer leur position');
    }

    const broadcast = {
      lat: data.lat,
      lng: data.lng,
      heading: data.heading,
      speed_kmh: data.speed_kmh,
      eta_minutes: null,
      updated_at: new Date().toISOString(),
    };

    if (data.order_id) {
      const room = `order:${data.order_id}`;
      this.server.to(room).emit('driver:location', broadcast);
    }

    // Log structuré (remplace InfluxDB en dev)
    await this.influx.logLocation({
      driver_id: client.user.sub,
      order_id: data.order_id,
      lat: data.lat,
      lng: data.lng,
      speed_kmh: data.speed_kmh,
      heading: data.heading,
    });
  }

  // ── Called by KafkaConsumerService ──────────────────────────────────────────

  broadcastOrderStatus(
    orderId: string,
    status: string,
    message: string,
  ): void {
    const room = `order:${orderId}`;
    this.server.to(room).emit('order:status', {
      status,
      message,
      timestamp: new Date().toISOString(),
    });

    if (status === 'delivered') {
      setTimeout(() => {
        this.server.socketsLeave(room);
        this.logger.log(`[WS] Room ${room} fermée après livraison`);
      }, 30_000);
    }
  }
}

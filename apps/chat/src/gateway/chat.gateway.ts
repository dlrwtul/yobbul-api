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
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import type { JwtPayload } from '@app/common';
import { ChatService } from '../chat.service';
import type { MessageType } from '../schemas/message.schema';

interface AuthenticatedSocket extends Socket {
  user: JwtPayload;
}

interface JoinRoomPayload {
  room_id: string;
}

interface SendMessagePayload {
  room_id: string;
  content: string;
  type?: MessageType;
}

@WebSocketGateway({
  namespace: '/chat',
  cors: { origin: '*', credentials: true },
  transports: ['websocket', 'polling'],
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly chatService: ChatService,
  ) {}

  handleConnection(client: Socket): void {
    const token =
      (client.handshake.auth as Record<string, string | undefined>).token ??
      (client.handshake.headers['authorization'] as string | undefined)?.replace('Bearer ', '');

    if (!token) {
      client.emit('error', { message: 'Authentication required' });
      client.disconnect(true);
      return;
    }

    try {
      const payload = this.jwt.verify<JwtPayload>(token);
      (client as AuthenticatedSocket).user = payload;
      this.logger.log(`[Chat WS] Connecte: ${payload.sub} (${client.id})`);
    } catch {
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const user = (client as AuthenticatedSocket).user;
    this.logger.log(`[Chat WS] Deconnecte: ${user?.sub ?? 'unknown'} (${client.id})`);
  }

  @SubscribeMessage('join:room')
  async handleJoinRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: JoinRoomPayload,
  ): Promise<void> {
    if (!payload?.room_id) throw new WsException('room_id requis');

    void client.join(payload.room_id);
    this.logger.log(`[Chat WS] ${client.user.sub} rejoint room ${payload.room_id}`);

    const recent = await this.chatService.getMessages(
      payload.room_id,
      client.user.sub,
      { limit: 30 },
    ).catch(() => []);

    client.emit('room:joined', {
      room_id: payload.room_id,
      messages: recent.reverse(),
    });
  }

  @SubscribeMessage('leave:room')
  handleLeaveRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: JoinRoomPayload,
  ): void {
    if (!payload?.room_id) return;
    void client.leave(payload.room_id);
    this.logger.log(`[Chat WS] ${client.user.sub} quitte room ${payload.room_id}`);
  }

  @SubscribeMessage('send:message')
  async handleSendMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: SendMessagePayload,
  ): Promise<void> {
    if (!payload?.room_id || !payload?.content?.trim()) {
      throw new WsException('room_id et content requis');
    }

    const message = await this.chatService.createMessage(
      payload.room_id,
      client.user.sub,
      payload.content.trim(),
      payload.type ?? 'text',
    );

    const event = {
      _id: message._id,
      room_id: message.room_id,
      sender_id: message.sender_id,
      content: message.content,
      type: message.type,
      created_at: message.createdAt,
    };

    this.server.to(payload.room_id).emit('message:new', event);
  }
}

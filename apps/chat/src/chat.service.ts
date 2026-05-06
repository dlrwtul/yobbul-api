import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Room } from './schemas/room.schema';
import { Message, MessageType } from './schemas/message.schema';
import { CreateRoomDto } from './dto/create-room.dto';
import { ListMessagesDto } from './dto/list-messages.dto';

@Injectable()
export class ChatService {
  constructor(
    @InjectModel(Room.name) private readonly roomModel: Model<Room>,
    @InjectModel(Message.name) private readonly messageModel: Model<Message>,
  ) {}

  async getOrCreateRoom(dto: CreateRoomDto, requesterId: string): Promise<Room> {
    const participants = Array.from(
      new Set([requesterId, ...(dto.participants ?? [])]),
    );
    const existing = await this.roomModel.findOne({ order_id: dto.order_id }).exec();
    if (existing) {
      const isParticipant = existing.participants.includes(requesterId);
      if (!isParticipant) {
        await this.roomModel.updateOne(
          { _id: existing._id },
          { $addToSet: { participants: requesterId } },
        );
        existing.participants.push(requesterId);
      }
      return existing;
    }
    return this.roomModel.create({ order_id: dto.order_id, participants });
  }

  async getUserRooms(userId: string): Promise<Room[]> {
    return this.roomModel
      .find({ participants: userId })
      .sort({ updatedAt: -1 })
      .exec();
  }

  async getMessages(
    roomId: string,
    userId: string,
    query: ListMessagesDto,
  ): Promise<Message[]> {
    const room = await this.roomModel.findById(roomId).exec();
    if (!room) throw new NotFoundException('Room introuvable');
    if (!room.participants.includes(userId)) {
      throw new ForbiddenException('Acces refuse');
    }

    const filter: Record<string, unknown> = { room_id: roomId };
    if (query.before) {
      filter['_id'] = { $lt: new Types.ObjectId(query.before) };
    }

    return this.messageModel
      .find(filter)
      .sort({ _id: -1 })
      .limit(query.limit ?? 30)
      .exec();
  }

  async createMessage(
    roomId: string,
    senderId: string,
    content: string,
    type: MessageType = 'text',
  ): Promise<Message> {
    const room = await this.roomModel.findById(roomId).exec();
    if (!room) throw new NotFoundException('Room introuvable');
    if (!room.participants.includes(senderId)) {
      throw new ForbiddenException('Non-participant');
    }
    const msg = await this.messageModel.create({ room_id: roomId, sender_id: senderId, content, type });
    await this.roomModel.updateOne({ _id: room._id }, { $set: { updatedAt: new Date() } });
    return msg;
  }
}

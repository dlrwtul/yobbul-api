import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type MessageType = 'text' | 'image';

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'messages' })
export class Message extends Document {
  @Prop({ required: true, index: true })
  room_id!: string;

  @Prop({ required: true })
  sender_id!: string;

  @Prop({ required: true })
  content!: string;

  @Prop({ type: String, enum: ['text', 'image'], default: 'text' })
  type!: MessageType;

  declare createdAt: Date;
}

export const MessageSchema = SchemaFactory.createForClass(Message);
MessageSchema.index({ room_id: 1, createdAt: -1 });

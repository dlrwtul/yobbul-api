import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ timestamps: true, collection: 'rooms' })
export class Room extends Document {
  @Prop({ required: true, unique: true, index: true })
  order_id!: string;

  @Prop({ type: [String], required: true })
  participants!: string[];

  declare createdAt: Date;
  declare updatedAt: Date;
}

export const RoomSchema = SchemaFactory.createForClass(Room);

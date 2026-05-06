import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ChatService } from './chat.service';
import { JwtVerifyGuard, RolesGuard, CurrentUser, Roles } from '@app/common';
import type { JwtPayload } from '@app/common';
import { CreateRoomDto } from './dto/create-room.dto';
import { ListMessagesDto } from './dto/list-messages.dto';

@Controller('chat')
@UseGuards(JwtVerifyGuard, RolesGuard)
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly reflector: Reflector,
  ) {}

  @Post('rooms')
  @Roles('client', 'driver')
  @HttpCode(HttpStatus.OK)
  getOrCreateRoom(
    @Body() dto: CreateRoomDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.chatService.getOrCreateRoom(dto, user.sub);
  }

  @Get('rooms')
  @Roles('client', 'driver')
  getUserRooms(@CurrentUser() user: JwtPayload) {
    return this.chatService.getUserRooms(user.sub);
  }

  @Get('rooms/:roomId/messages')
  @Roles('client', 'driver')
  getMessages(
    @Param('roomId') roomId: string,
    @Query() query: ListMessagesDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.chatService.getMessages(roomId, user.sub, query);
  }
}

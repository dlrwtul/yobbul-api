import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { JwtVerifyGuard, RolesGuard } from '@app/common';

const chatServiceMock = {
  getOrCreateRoom: jest.fn(),
  getUserRooms: jest.fn(),
  getMessages: jest.fn(),
};

const mockUser = { sub: 'user-a', phone: '+221700000001', roles: ['client'] };

describe('ChatController', () => {
  let controller: ChatController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: ChatService, useValue: chatServiceMock },
        { provide: Reflector, useValue: new Reflector() },
      ],
    })
      .overrideGuard(JwtVerifyGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ChatController>(ChatController);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getOrCreateRoom delegates to service', async () => {
    const room = { _id: 'room-1', order_id: 'order-1' };
    chatServiceMock.getOrCreateRoom.mockResolvedValue(room);
    const result = await controller.getOrCreateRoom({ order_id: 'order-1' }, mockUser as any);
    expect(chatServiceMock.getOrCreateRoom).toHaveBeenCalledWith({ order_id: 'order-1' }, 'user-a');
    expect(result).toBe(room);
  });

  it('getUserRooms delegates to service', async () => {
    chatServiceMock.getUserRooms.mockResolvedValue([]);
    const result = await controller.getUserRooms(mockUser as any);
    expect(chatServiceMock.getUserRooms).toHaveBeenCalledWith('user-a');
    expect(result).toEqual([]);
  });

  it('getMessages delegates to service', async () => {
    chatServiceMock.getMessages.mockResolvedValue([]);
    const result = await controller.getMessages('room-1', { limit: 10 }, mockUser as any);
    expect(chatServiceMock.getMessages).toHaveBeenCalledWith('room-1', 'user-a', { limit: 10 });
    expect(result).toEqual([]);
  });
});

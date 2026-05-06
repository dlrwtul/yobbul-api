import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ChatService } from './chat.service';
import { Room } from './schemas/room.schema';
import { Message } from './schemas/message.schema';

const mockRoom = {
  _id: new Types.ObjectId(),
  order_id: 'order-1',
  participants: ['user-a', 'user-b'],
  updatedAt: new Date(),
};

const mockMessage = {
  _id: new Types.ObjectId(),
  room_id: mockRoom._id.toString(),
  sender_id: 'user-a',
  content: 'Hello',
  type: 'text',
  createdAt: new Date(),
};

const roomModelMock = {
  findOne: jest.fn(),
  findById: jest.fn(),
  find: jest.fn(),
  updateOne: jest.fn(),
  create: jest.fn(),
};

const messageModelMock = {
  find: jest.fn(),
  create: jest.fn(),
};

describe('ChatService', () => {
  let service: ChatService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        { provide: getModelToken(Room.name), useValue: roomModelMock },
        { provide: getModelToken(Message.name), useValue: messageModelMock },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getOrCreateRoom', () => {
    it('returns existing room when order_id matches', async () => {
      roomModelMock.findOne.mockReturnValue({ exec: () => Promise.resolve(mockRoom) });
      const result = await service.getOrCreateRoom({ order_id: 'order-1' }, 'user-a');
      expect(result).toBe(mockRoom);
      expect(roomModelMock.findOne).toHaveBeenCalledWith({ order_id: 'order-1' });
    });

    it('creates room when none exists', async () => {
      roomModelMock.findOne.mockReturnValue({ exec: () => Promise.resolve(null) });
      roomModelMock.create.mockResolvedValue(mockRoom);
      const result = await service.getOrCreateRoom({ order_id: 'order-new' }, 'user-a');
      expect(roomModelMock.create).toHaveBeenCalled();
      expect(result).toBe(mockRoom);
    });
  });

  describe('getMessages', () => {
    it('throws NotFoundException when room does not exist', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(null) });
      await expect(service.getMessages('nonexistent', 'user-a', {})).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when user is not a participant', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(mockRoom) });
      await expect(service.getMessages(mockRoom._id.toString(), 'stranger', {})).rejects.toThrow(ForbiddenException);
    });

    it('returns messages for participant', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(mockRoom) });
      messageModelMock.find.mockReturnValue({
        sort: () => ({ limit: () => ({ exec: () => Promise.resolve([mockMessage]) }) }),
      });
      const result = await service.getMessages(mockRoom._id.toString(), 'user-a', { limit: 10 });
      expect(result).toEqual([mockMessage]);
    });
  });

  describe('createMessage', () => {
    it('throws NotFoundException when room does not exist', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(null) });
      await expect(service.createMessage('bad-id', 'user-a', 'hello')).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException for non-participant', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(mockRoom) });
      await expect(service.createMessage(mockRoom._id.toString(), 'stranger', 'hi')).rejects.toThrow(ForbiddenException);
    });

    it('persists and returns message', async () => {
      roomModelMock.findById.mockReturnValue({ exec: () => Promise.resolve(mockRoom) });
      roomModelMock.updateOne.mockResolvedValue({});
      messageModelMock.create.mockResolvedValue(mockMessage);
      const result = await service.createMessage(mockRoom._id.toString(), 'user-a', 'Hello');
      expect(result).toBe(mockMessage);
      expect(messageModelMock.create).toHaveBeenCalledWith(
        expect.objectContaining({ content: 'Hello', sender_id: 'user-a' }),
      );
    });
  });
});

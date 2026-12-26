import { Test, TestingModule } from '@nestjs/testing';
import { TicketsService } from '../tickets.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTicketDto } from '../dto/create-ticket.dto';
import { UpdateTicketDto } from '../dto/update-ticket.dto';
import { Ticket } from '@prisma/client';

describe('TicketsService', () => {
  let service: TicketsService;
  let prismaMock: Partial<PrismaService>;

  const mockTicket: Ticket = {
    id: 1,
    title: 'Sample ticket',
    description: 'Sample description',
    status: 'OPEN',
    ownerId: 1,
    assigneeId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    owner: {
      id: 1,
      email: 'owner@example.com',
      name: 'Owner Name',
    } as any,
    assignee: null,
    comments: [],
  } as any;

  beforeEach(async () => {
    prismaMock = {
      ticket: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<TicketsService>(TicketsService);
  });

  describe('createTicket', () => {
    it('should create a ticket', async () => {
      const dto: CreateTicketDto = {
        title: 'New ticket',
        description: 'Desc',
        ownerId: 1,
        assigneeId: 2,
        status: 'OPEN',
      };
      prismaMock.ticket.create.mockResolvedValue(mockTicket);
      const result = await service.createTicket(dto);
      expect(prismaMock.ticket.create).toHaveBeenCalledWith({
        data: {
          title: dto.title,
          description: dto.description,
          status: dto.status ?? 'OPEN',
          owner: { connect: { id: dto.ownerId } },
          assignee: { connect: { id: dto.assigneeId } },
        },
      });
      expect(result).toEqual(mockTicket);
    });
  });

  describe('findAll', () => {
    it('should return an array of tickets', async () => {
      const tickets: Ticket[] = [mockTicket];
      prismaMock.ticket.findMany.mockResolvedValue(tickets);
      const result = await service.findAll();
      expect(prismaMock.ticket.findMany).toHaveBeenCalled();
      expect(result).toEqual(tickets);
    });
  });

  describe('findById', () => {
    it('should return a ticket by id', async () => {
      prismaMock.ticket.findUnique.mockResolvedValue(mockTicket);
      const result = await service.findById(1);
      expect(prismaMock.ticket.findUnique).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result).toEqual(mockTicket);
    });
  });

  describe('updateTicket', () => {
    it('should update fields', async () => {
      const updateDto: UpdateTicketDto = { status: 'IN_PROGRESS' };
      prismaMock.ticket.update.mockResolvedValue(mockTicket);
      const result = await service.updateTicket(1, updateDto);
      expect(prismaMock.ticket.update).toHaveBeenCalledWith({
        where: { id: 1 },
        data: { status: 'IN_PROGRESS' },
      });
      expect(result.status).toBe('IN_PROGRESS');
    });
  });
});
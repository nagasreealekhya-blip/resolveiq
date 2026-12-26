import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { Ticket } from '@prisma/client';

@Injectable()
export class TicketsService {
  constructor(private prisma: PrismaService) {}

  async createTicket(dto: CreateTicketDto): Promise<Ticket> {
    return this.prisma.ticket.create({
      data: {
        title: dto.title,
        description: dto.description,
        status: dto.status ?? 'OPEN',
        owner: { connect: { id: dto.ownerId } },
        ...(dto.assigneeId && { assignee: { connect: { id: dto.assigneeId } } }),
      },
    });
  }

  async findAll(): Promise<Ticket[]> {
    return this.prisma.ticket.findMany();
  }

  async findById(id: number): Promise<Ticket> {
    return this.prisma.ticket.findUnique({ where: { id } });
  }

  async updateTicket(id: number, dto: UpdateTicketDto): Promise<Ticket> {
    const data: any = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.ownerId !== undefined) data.owner = { connect: { id: dto.ownerId } };
    if (dto.assigneeId !== undefined) data.assignee = { connect: { id: dto.assigneeId } };
    return this.prisma.ticket.update({ where: { id }, data });
  }

  async summarizeTicket(id: number): Promise<string> {
    return this.aiService.summarizeTicket(id);
  }
}
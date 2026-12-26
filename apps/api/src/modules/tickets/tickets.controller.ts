import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';

@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post()
  @UseGuards(AuthGuard, RolesGuard)
  async create(@Body() createDto: CreateTicketDto) {
    return this.ticketsService.createTicket(createDto);
  }

  @Get()
  async findAll() {
    return this.ticketsService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.ticketsService.findById(+id);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, RolesGuard)
  async update(@Param('id') id: string, @Body() updateDto: UpdateTicketDto) {
    return this.ticketsService.updateTicket(+id, updateDto);
  }

  @Post(':id/summary')
  @UseGuards(AuthGuard, RolesGuard)
  async summarize(@Param('id') id: string) {
    return this.ticketsService.summarizeTicket(+id);
  }
}
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Ticket } from '@prisma/client';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private prisma: PrismaService) {}

  async summarizeTicket(ticketId: number): Promise<string> {
    // Try Ollama
    try {
      const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'llama2', // adjust as needed
          prompt: `Summarize the following ticket in 2-3 sentences: \n\nTitle: ${ticketId}\n`,
          stream: false,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const summary = data?.response?.trim() ?? 'No summary available.';
      return summary;
    } catch (err) {
      this.logger.warn('Ollama summarization failed, using fallback', err);
      // Fallback heuristic: simple text based on ticket owner
      const ticket = await this.prisma.ticket.findUnique({ where: { id: ticketId } });
      if (!ticket) {
        throw new Error('Ticket not found');
      }
      return `Ticket #${ticket.id} is assigned to ${ticket.owner.name}.`;
    }
  }
}
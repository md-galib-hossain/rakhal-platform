import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { SupportCategory } from '@prisma/client';
import { telegramConfig } from 'src/core/config/env';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';

const SEND_TIMEOUT_MS = 5_000;

export interface NewTicketAlert {
  ticketCode: string;
  category: SupportCategory;
  farmId: string;
  hasScreenshot: boolean;
}

/**
 * Tells the Rakhal team about a new support ticket in a private Telegram group.
 * The ticket's message and screenshot are deliberately left out: farm data stays
 * in the admin panel. Unset bot token or chat id means no alert.
 */
@Injectable()
export class TicketAlertService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(telegramConfig.KEY)
    private readonly config: ConfigType<typeof telegramConfig>,
    logger: LoggerService,
  ) {
    this.log = logger.setContext(TicketAlertService.name);
  }

  /** Never rejects: the ticket is already saved. */
  async newTicket(alert: NewTicketAlert): Promise<void> {
    const { botToken, adminChatId, adminAppUrl } = this.config;
    if (!botToken || !adminChatId) return;

    try {
      const farm = await this.prisma.farm.findUnique({
        where: { id: alert.farmId },
        select: { name: true },
      });
      const lines = [
        `New support ticket ${alert.ticketCode}`,
        `Category: ${alert.category}`,
        `Farm: ${farm?.name ?? alert.farmId}`,
      ];
      if (alert.hasScreenshot) lines.push('Screenshot attached');
      if (adminAppUrl) {
        lines.push(`${adminAppUrl.replace(/\/+$/, '')}/feedback`);
      }

      // Plain text (no parse_mode), so a farm name cannot inject markup.
      const res = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: adminChatId,
            text: lines.join('\n'),
          }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        },
      );
      if (!res.ok) {
        this.log.warn('New ticket alert rejected', {
          ticketCode: alert.ticketCode,
          status: res.status,
        });
      }
    } catch (err) {
      this.log.warn('New ticket alert failed', {
        ticketCode: alert.ticketCode,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

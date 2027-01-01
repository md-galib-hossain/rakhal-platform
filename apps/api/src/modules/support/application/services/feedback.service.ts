import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FeedbackStatus,
  MediaCategory,
  MediaUsage,
  SupportFeedback,
  SupportFeedbackUpdate,
} from '@prisma/client';
import { getCursorArgs, toCursorPage } from 'src/common/pagination';
import { CursorPaginationQueryDto } from 'src/common/pagination/cursor-pagination.dto';
import { NotificationService } from 'src/modules/notification/application/services/notification.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { MediaService } from 'src/modules/media/application/services/media.service';
import { CreateFeedbackDto } from '../../presentation/dto/create-feedback.dto';
import { UpdateFeedbackDto } from '../../presentation/dto/update-feedback.dto';
import { TicketAlertService } from './ticket-alert.service';

/**
 * Support feedback (RAKHAL-242, PRD §36.7). A farm user submits a categorized
 * message + optional screenshot (processed through the `MediaService`); the Rakhal
 * team triages it from the `admin-api` inbox. Feedback is intentionally *not*
 * farm-scoped on the admin read side — the team sees every farm's tickets.
 */
@Injectable()
export class FeedbackService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly notifications: NotificationService,
    private readonly ticketAlert: TicketAlertService,
    logger: LoggerService,
  ) {
    this.log = logger.setContext(FeedbackService.name);
  }

  /** `POST /feedback` — any farm member. Screenshot is optional. */
  async submit(
    farmId: string,
    userId: string,
    dto: CreateFeedbackDto,
    file?: { buffer: Buffer; originalname?: string; size?: number },
  ) {
    let screenshotAssetId: string | null = null;
    if (file?.buffer?.length) {
      const asset = await this.media.uploadImage({
        farmId,
        uploadedByUserId: userId,
        category: MediaCategory.SUPPORT,
        usage: MediaUsage.FEEDBACK_SCREENSHOT,
        file,
      });
      screenshotAssetId = asset.id;
    }

    const feedback = await this.prisma.supportFeedback.create({
      data: {
        farmId,
        userId,
        category: dto.category,
        message: dto.message,
        screenshotAssetId,
      },
    });
    this.log.info('Support feedback submitted', {
      feedbackId: feedback.id,
      farmId,
      category: dto.category,
      hasScreenshot: Boolean(screenshotAssetId),
    });
    // Not awaited: a slow Telegram must not delay the user's submit.
    void this.ticketAlert.newTicket({
      ticketCode: feedback.publicId,
      category: feedback.category,
      farmId,
      hasScreenshot: Boolean(screenshotAssetId),
    });

    return {
      id: feedback.id,
      ticket_code: feedback.publicId,
      status: feedback.status,
      created_at: feedback.createdAt.toISOString(),
    };
  }

  /** `GET /feedback` — the caller's own tickets on this farm, newest first. */
  async listMine(
    farmId: string,
    userId: string,
    query: CursorPaginationQueryDto,
  ) {
    const rows = await this.prisma.supportFeedback.findMany({
      where: { farmId, userId },
      orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
      ...getCursorArgs(query),
    });
    const page = toCursorPage(rows, query);
    return { items: page.items.map((r) => this.present(r)), meta: page.meta };
  }

  /** `GET /feedback/:id` — one of the caller's tickets with its history. */
  async getMine(farmId: string, userId: string, id: string) {
    const row = await this.prisma.supportFeedback.findFirst({
      where: { id, farmId, userId },
      include: { updates: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) throw new NotFoundException('Feedback not found');
    return {
      ...this.present(row),
      screenshot: await this.screenshot(row),
      updates: row.updates.map((u) => this.presentUpdate(u)),
    };
  }

  /** `GET /admin/feedback` — the triage inbox (newest first, optional status filter). */
  async listForAdmin(status?: FeedbackStatus) {
    const rows = await this.prisma.supportFeedback.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { updates: { orderBy: { createdAt: 'asc' } } },
    });
    return Promise.all(rows.map((row) => this.presentAdmin(row)));
  }

  /** `PATCH /admin/feedback/:id` — move status, reply to the reporter, keep an internal note. */
  async updateStatus(id: string, adminId: string, dto: UpdateFeedbackDto) {
    const existing = await this.prisma.supportFeedback.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Feedback not found');
    if (dto.expectedStatus && dto.expectedStatus !== existing.status) {
      throw new ConflictException(
        'This ticket changed since you opened it. Reload and try again.',
      );
    }

    const isResolving =
      dto.status === FeedbackStatus.RESOLVED ||
      dto.status === FeedbackStatus.CLOSED;
    const reply = dto.reply || null;
    // An internal note alone is not news for the reporter.
    const isNews = dto.status !== existing.status || reply !== null;

    const updated = await this.prisma.supportFeedback.update({
      where: { id },
      data: {
        status: dto.status,
        adminNote: dto.adminNote ?? existing.adminNote,
        resolvedByAdminId: isResolving ? adminId : null,
        resolvedAt: isResolving ? (existing.resolvedAt ?? new Date()) : null,
        ...(isNews && {
          updates: {
            create: { status: dto.status, message: reply, adminId },
          },
        }),
      },
      include: { updates: { orderBy: { createdAt: 'asc' } } },
    });
    this.log.info('Support feedback triaged', {
      feedbackId: id,
      adminId,
      status: dto.status,
    });
    if (isNews) await this.notifyReporter(updated);
    return this.presentAdmin(updated);
  }

  /** Best-effort: the ticket is already saved, a failed notice must not fail the admin's save. */
  private async notifyReporter(fb: SupportFeedback) {
    try {
      await this.notifications.notifyUsers({
        farmId: fb.farmId,
        userIds: [fb.userId],
        eventKey: 'support_ticket_updated',
        title: 'Update on your report',
        message: `The Rakhal team updated ticket ${fb.publicId}.`,
        link: `/support?ticket=${fb.id}`,
        params: { code: fb.publicId },
      });
    } catch (err) {
      this.log.warn('Ticket update notice failed', {
        feedbackId: fb.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private present(fb: SupportFeedback) {
    return {
      id: fb.id,
      ticket_code: fb.publicId,
      category: fb.category,
      message: fb.message,
      status: fb.status,
      resolved_at: fb.resolvedAt ? fb.resolvedAt.toISOString() : null,
      created_at: fb.createdAt.toISOString(),
      updated_at: fb.updatedAt.toISOString(),
    };
  }

  private presentUpdate(u: SupportFeedbackUpdate) {
    return {
      status: u.status,
      message: u.message,
      created_at: u.createdAt.toISOString(),
    };
  }

  /** Signed for the ticket's own farm. Best-effort: a missing or deleted asset is null. */
  private screenshot(fb: SupportFeedback) {
    return fb.screenshotAssetId
      ? this.media
          .presentUrls(fb.farmId, fb.screenshotAssetId, true)
          .catch(() => null)
      : Promise.resolve(null);
  }

  private async presentAdmin(
    fb: SupportFeedback & { updates: SupportFeedbackUpdate[] },
  ) {
    return {
      id: fb.id,
      ticket_code: fb.publicId,
      farm_id: fb.farmId,
      user_id: fb.userId,
      category: fb.category,
      message: fb.message,
      status: fb.status,
      admin_note: fb.adminNote,
      screenshot: await this.screenshot(fb),
      updates: fb.updates.map((u) => this.presentUpdate(u)),
      resolved_by_admin_id: fb.resolvedByAdminId,
      resolved_at: fb.resolvedAt ? fb.resolvedAt.toISOString() : null,
      created_at: fb.createdAt.toISOString(),
    };
  }
}

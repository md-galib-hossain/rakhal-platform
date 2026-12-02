import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { CattleDispositionType } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  eventError,
  parsePayload,
} from 'src/modules/animal-events/application/parse-payload';
import {
  EventHandler,
  EventHandlerRegistry,
  HandlerInput,
  HandlerResult,
} from 'src/modules/animal-events/application/event-handler';
import { AnimalEventTypeKey } from 'src/modules/animal-events/domain/catalogue';
import { DisposeCattleDto } from '../../presentation/dto/dispose-cattle.dto';
import { RecordBcsDto } from '../../presentation/dto/record-bcs.dto';
import { RecordWeightDto } from '../../presentation/dto/record-weight.dto';
import { BcsService } from '../services/bcs.service';
import { CattleService } from '../services/cattle.service';
import { WeightService } from '../services/weight.service';

const DISPOSITION_TYPE_BY_EVENT: Record<
  'SOLD' | 'DIED' | 'CULLED',
  CattleDispositionType
> = {
  SOLD: CattleDispositionType.SALE,
  DIED: CattleDispositionType.DEATH,
  CULLED: CattleDispositionType.CULL,
};

/** RAKHAL-481 + Events Hub: WEIGHT, BCS, MOVE, SOLD, DIED, CULLED through cattle services. */
@Injectable()
export class CattleEventHandler implements EventHandler, OnModuleInit {
  static readonly supports: AnimalEventTypeKey[] = [
    'WEIGHT',
    'BCS',
    'MOVE',
    'SOLD',
    'DIED',
    'CULLED',
  ];

  constructor(
    private readonly weights: WeightService,
    private readonly bcs: BcsService,
    private readonly cattle: CattleService,
    private readonly prisma: PrismaService,
    private readonly registry: EventHandlerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(CattleEventHandler.supports, this);
  }

  async handle(
    type: AnimalEventTypeKey,
    i: HandlerInput,
  ): Promise<HandlerResult> {
    const raw = {
      ...i.payload,
      date: i.eventAt.toISOString(),
      notes: i.notes ?? i.payload.notes,
    };
    if (type === 'WEIGHT') {
      const dto = await parsePayload(RecordWeightDto, raw);
      const res = await this.weights.recordWeight(
        i.farmId,
        i.userId,
        i.cattleId,
        dto,
      );
      return { detail: res.record };
    }
    if (type === 'BCS') {
      const dto = await parsePayload(RecordBcsDto, raw);
      const res = await this.bcs.recordBcs(i.farmId, i.userId, i.cattleId, dto);
      return { detail: res.record };
    }
    if (type === 'MOVE') {
      return this.handleMove(i);
    }
    if (type === 'SOLD' || type === 'DIED' || type === 'CULLED') {
      const disposeType = DISPOSITION_TYPE_BY_EVENT[type];
      const dto = await parsePayload(DisposeCattleDto, {
        type: disposeType,
        date: i.eventAt.toISOString(),
        reason: i.payload.reason ?? i.notes ?? i.payload.notes,
        price: i.payload.price,
      });
      const disposition = await this.cattle.recordDisposition(
        i.farmId,
        i.userId,
        i.cattleId,
        {
          type: dto.type,
          date: new Date(dto.date),
          reason: dto.reason,
          price: dto.price,
        },
      );
      return { detail: disposition };
    }
    throw eventError(
      'EVENT_TYPE_NOT_SUPPORTED',
      `Unsupported cattle event type ${type}`,
    );
  }

  private async handleMove(i: HandlerInput): Promise<HandlerResult> {
    const rawTarget = i.payload.toShedId ?? i.payload.shedId;
    const targetShedId = typeof rawTarget === 'string' ? rawTarget.trim() : '';
    if (!targetShedId) {
      throw eventError(
        'EVENT_PAYLOAD_INVALID',
        'MOVE requires payload.shedId or payload.toShedId',
      );
    }
    const shed = await this.prisma.shed.findFirst({
      where: { id: targetShedId, farmId: i.farmId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!shed) {
      throw new NotFoundException('Shed not found');
    }
    const cow = await this.prisma.cattle.findUnique({
      where: { id: i.cattleId },
      select: { shedId: true },
    });
    await this.prisma.cattle.update({
      where: { id: i.cattleId },
      data: { shedId: shed.id },
    });
    return {
      detail: null,
      headerData: {
        shedId: shed.id,
        shedName: shed.name,
        ...(cow?.shedId ? { fromShedId: cow.shedId } : {}),
      },
    };
  }
}

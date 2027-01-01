import { SupportCategory } from '@prisma/client';
import { TicketAlertService } from './ticket-alert.service';

const alert = {
  ticketCode: 'T-7K4M2X',
  category: Object.values(SupportCategory)[0],
  farmId: 'farm-1',
  hasScreenshot: true,
};

function build(config: Record<string, string | undefined>) {
  const log = { warn: jest.fn() };
  const prisma = {
    farm: { findUnique: jest.fn().mockResolvedValue({ name: '<b>Demo</b>' }) },
  };
  const service = new TicketAlertService(
    prisma as never,
    config as never,
    { setContext: () => log } as never,
  );
  return { service, prisma, log };
}

const configured = {
  botToken: 'test-token',
  adminChatId: '-100123',
  adminAppUrl: 'https://admin.example.test/',
};

describe('TicketAlertService', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true, status: 200 } as Response);
  });

  afterEach(() => fetchMock.mockRestore());

  it('sends code, category, farm and panel link as plain text', async () => {
    const { service } = build(configured);

    await service.newTicket(alert);

    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toBe('https://api.telegram.org/bottest-token/sendMessage');
    expect(JSON.parse(init.body)).toEqual({
      chat_id: '-100123',
      text: [
        'New support ticket T-7K4M2X',
        `Category: ${alert.category}`,
        'Farm: <b>Demo</b>',
        'Screenshot attached',
        'https://admin.example.test/feedback',
      ].join('\n'),
    });
  });

  it.each(['botToken', 'adminChatId'] as const)(
    'does nothing without %s',
    async (key) => {
      const { service, prisma } = build({ ...configured, [key]: undefined });

      await service.newTicket(alert);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(prisma.farm.findUnique).not.toHaveBeenCalled();
    },
  );

  it('logs a rejected send', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400 });
    const { service, log } = build(configured);

    await service.newTicket(alert);

    expect(log.warn).toHaveBeenCalled();
  });

  it('never rejects when Telegram is unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'));
    const { service, log } = build(configured);

    await expect(service.newTicket(alert)).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalled();
  });
});

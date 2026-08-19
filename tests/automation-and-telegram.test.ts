import { describe, expect, it, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { TelegramAlertService } from '../src/backend/services/telegram-alert.service';
import { processAutomationTask } from '../src/backend/jobs/automation.worker';
import { prisma } from '../src/backend/database/prisma';

vi.mock('axios');


describe('TelegramAlertService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('skips sending when TELEGRAM_BOT_TOKEN is not configured', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;

    const result = await TelegramAlertService.notifyViolation('test_profile', 2, 'US');
    expect(result).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('sends formatted message to Telegram when configured', async () => {
    process.env.TELEGRAM_BOT_TOKEN = '123456:ABC-DEF';
    process.env.TELEGRAM_CHAT_ID = '-100987654321';

    vi.mocked(axios.post).mockResolvedValue({ data: { ok: true } } as any);

    const result = await TelegramAlertService.notifyViolation('acc_us_01', 3, 'US');
    expect(result).toBe(true);
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.telegram.org/bot123456:ABC-DEF/sendMessage',
      expect.objectContaining({
        chat_id: '-100987654321',
        parse_mode: 'HTML',
      }),
      expect.any(Object),
    );
  });

  it('formats balance milestone notification properly', async () => {
    process.env.TELEGRAM_BOT_TOKEN = '123456:ABC-DEF';
    process.env.TELEGRAM_CHAT_ID = '-100987654321';

    vi.mocked(axios.post).mockResolvedValue({ data: { ok: true } } as any);

    const result = await TelegramAlertService.notifyBalanceMilestone('acc_beta_01', 1250.5, 5400.0);
    expect(result).toBe(true);
  });
});

describe('Automation Task Worker', () => {
  it('gracefully handles missing task or non-pending status', async () => {
    vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 0 } as any);
    await expect(processAutomationTask('non_existent_task')).resolves.toBeUndefined();
  });
});

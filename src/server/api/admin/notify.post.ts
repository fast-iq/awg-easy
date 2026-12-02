import z from 'zod';
import { isSafeWebhookUrl, NOTIFY_EVENT_KEYS } from '#shared/utils/notify';

const NotifyConfigSchema = z.object({
  enabled: z.boolean(),
  telegramBotToken: z.string().max(255),
  telegramChatId: z.string().max(255),
  webhookUrl: z.string().max(2048).refine(isSafeWebhookUrl, {
    message: 'zod.notify.webhookUrl',
  }),
  events: z
    .array(z.enum(['*', ...(NOTIFY_EVENT_KEYS as readonly string[])]))
    .max(NOTIFY_EVENT_KEYS.length + 1),
});

export default definePermissionEventHandler(
  'admin',
  'any',
  async ({ event, user }) => {
    const data = await readValidatedBody(
      event,
      validateZod(NotifyConfigSchema, event)
    );
    await Database.general.setNotifyConfig(data);
    invalidateNotifyConfigCache();
    logAudit(event, user, 'admin.config_updated', 'notify', {
      // never echo secrets into the audit log
      enabled: data.enabled,
      telegram:
        data.telegramBotToken.trim() !== '' &&
        data.telegramChatId.trim() !== '',
      webhook: data.webhookUrl.trim() !== '',
      events: data.events,
    });
    return { success: true };
  }
);

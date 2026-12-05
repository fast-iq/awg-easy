import { reportUploadKey } from '../../utils/reportKey';

export default definePermissionEventHandler('admin', 'any', async () => {
  const config = await Database.general.getNotifyConfig();
  const token = config?.telegramBotToken.trim() ?? '';
  if (token === '') {
    return { key: null };
  }
  return { key: reportUploadKey(token) };
});

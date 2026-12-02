// Notification settings for the admin form (Telegram + generic webhook).
export default definePermissionEventHandler('admin', 'any', async () => {
  return await Database.general.getNotifyConfig();
});

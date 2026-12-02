// Deliver a test message through the saved channels (ignores the enabled
// flag and the throttle so credentials can be verified before switching on).
export default definePermissionEventHandler('admin', 'any', async () => {
  const config = await Database.general.getNotifyConfig();
  return await sendTestNotification(config);
});

export default definePermissionEventHandler(
  'clients',
  'update',
  async ({ event, user, checkPermissions }) => {
    const client = await getAuthorizedClient(event, checkPermissions);

    // enabling an expired client silently did nothing useful — the peer is
    // still rejected by the expiry check; ask to extend it first (upstream #2594)
    if (client.expiresAt !== null && new Date() > new Date(client.expiresAt)) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'Client is expired. Please update the expiration date first.',
        message: 'Client is expired. Please update the expiration date first.',
      });
    }

    await Database.clients.toggle(client.id, true);
    await WireGuard.saveConfig();

    logAudit(event, user, 'client.enabled', client.name, {
      clientId: client.id,
    });

    return { success: true };
  }
);

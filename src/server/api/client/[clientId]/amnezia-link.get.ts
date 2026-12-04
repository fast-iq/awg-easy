export default definePermissionEventHandler(
  'clients',
  'view',
  async ({ event, checkPermissions }) => {
    const client = await getAuthorizedClient(event, checkPermissions);

    const link = await WireGuard.getClientAmneziaShareLink({
      clientId: client.id,
    });

    setHeader(event, 'Content-Type', 'text/plain; charset=utf-8');
    return link;
  }
);

// AuditService against the real migration 0003: entry round-trip, listing
// order, action filter, and the 90-day retention prune. The service is
// imported straight from its TypeScript source (same pattern as the traffic
// tests), so coverage instruments the real file.
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { AuditService } from '../server/database/repositories/audit/service';

async function freshService() {
  const client = createClient({ url: ':memory:' });
  const sql = readFileSync(
    resolve(
      import.meta.dirname,
      '../server/database/migrations/0003_big_purple_man.sql'
    ),
    'utf8'
  );
  for (const stmt of sql.split('--> statement-breakpoint')) {
    const trimmed = stmt.trim();
    if (trimmed) await client.executeMultiple(trimmed);
  }
  return { svc: new AuditService(drizzle({ client })), client };
}

test('entries round-trip and list newest first', async () => {
  const { svc } = await freshService();
  await svc.create({
    userId: 1,
    username: 'admin',
    action: 'client.created',
    target: 'laptop',
    details: { clientId: 7 },
    ip: '1.2.3.4',
  });
  await svc.create({
    userId: null,
    username: 'anonymous',
    action: 'login_failed',
    target: 'admin',
    ip: '9.9.9.9',
  });

  const rows = await svc.list({ limit: 10, offset: 0 });
  expect(rows.length).toBe(2);
  expect(rows[0].username).toBe('anonymous');
  expect(rows[0].details).toBeNull();
  expect(rows[1].action).toBe('client.created');
  expect(rows[1].details).toEqual({ clientId: 7 });

  const filtered = await svc.list({
    limit: 10,
    offset: 0,
    action: 'login_failed',
  });
  expect(filtered.length).toBe(1);
  expect(filtered[0].ip).toBe('9.9.9.9');
});

test('prune deletes only rows older than the retention cutoff', async () => {
  const { svc, client } = await freshService();
  await svc.create({ userId: 1, username: 'admin', action: 'login' });
  await svc.create({ userId: 1, username: 'admin', action: 'login' });

  // age the first entry past the 90-day cutoff, push the second to the future
  await client.executeMultiple(
    `UPDATE audit_log_table SET ts = '2000-01-01 00:00:00' WHERE id = 1;
     UPDATE audit_log_table SET ts = '2999-01-01 00:00:00' WHERE id = 2;`
  );

  await svc.prune(90);

  const rows = await svc.list({ limit: 10, offset: 0 });
  expect(rows.length).toBe(1);
  expect(String(rows[0].ts)).toContain('2999-01-01');
});

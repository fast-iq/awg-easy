import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, test } from 'vitest';

import { readSecret } from '#server/utils/secret';

const dir = mkdtempSync(join(tmpdir(), 'awg-secrets-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  delete process.env.INIT_PASSWORD;
  delete process.env.INIT_PASSWORD_FILE;
});

function file(name, content) {
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
}

describe('readSecret (upstream #2938)', () => {
  test('reads the plain env var', () => {
    process.env.INIT_PASSWORD = 's3cret';
    expect(readSecret('INIT_PASSWORD')).toBe('s3cret');
  });

  test('reads from file and strips one trailing LF', () => {
    process.env.INIT_PASSWORD_FILE = file(
      'lf',
      Buffer.from('s3cret\n', 'utf-8')
    );
    expect(readSecret('INIT_PASSWORD')).toBe('s3cret');
  });

  test('strips CRLF but keeps inner newlines/spaces', () => {
    process.env.INIT_PASSWORD_FILE = file(
      'crlf',
      Buffer.from('a b\nc\r\n', 'utf-8')
    );
    expect(readSecret('INIT_PASSWORD')).toBe('a b\nc');
  });

  test('rejects both variables', () => {
    process.env.INIT_PASSWORD = 'x';
    process.env.INIT_PASSWORD_FILE = file('both', 'y');
    expect(() => readSecret('INIT_PASSWORD')).toThrow(/mutually exclusive/);
  });

  test('rejects unreadable file', () => {
    process.env.INIT_PASSWORD_FILE = join(dir, 'does-not-exist');
    expect(() => readSecret('INIT_PASSWORD')).toThrow(/Cannot read/);
  });

  test('rejects malformed UTF-8', () => {
    process.env.INIT_PASSWORD_FILE = file('bad', Buffer.from([0xff, 0xfe]));
    expect(() => readSecret('INIT_PASSWORD')).toThrow(/valid UTF-8/);
  });

  test('rejects empty file', () => {
    process.env.INIT_PASSWORD_FILE = file('empty', '');
    expect(() => readSecret('INIT_PASSWORD')).toThrow(/is empty/);
  });
});

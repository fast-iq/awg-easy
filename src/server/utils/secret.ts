import { readFileSync } from 'node:fs';

/**
 * Secret from environment or mounted file (upstream wg-easy #2938).
 *
 * For every credential `NAME`, `NAME_FILE` may be used instead: it points to
 * a file inside the container (Docker/Podman secrets, /run/secrets/…).
 * Exactly one of the two may be set.
 */
export function readSecret(name: string): string | undefined {
  const direct = process.env[name];
  const file = process.env[`${name}_FILE`];

  if (direct !== undefined && file !== undefined) {
    throw new Error(`${name} and ${name}_FILE are mutually exclusive`);
  }

  if (file === undefined) {
    return direct;
  }

  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch {
    throw new Error(`Cannot read ${name}_FILE: ${file}`);
  }

  let value: string;
  try {
    // fatal decoder: reject malformed UTF-8 instead of silently inserting
    // U+FFFD into a credential
    value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${name}_FILE does not contain valid UTF-8: ${file}`);
  }

  // strip one final line ending (LF or CRLF), keep every other character
  value = value.replace(/\r?\n$/, '');

  if (value.length === 0) {
    throw new Error(`${name}_FILE is empty: ${file}`);
  }

  return value;
}

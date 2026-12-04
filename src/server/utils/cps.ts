import { randomBytes, randomInt } from 'node:crypto';

/**
 * CPS (signature) obfuscation profile generator — a port of the
 * Pashgen/awg3-webui `cps_generator.py` (itself a port of
 * Vadim-Khristenko/AmneziaWG-Architect).
 *
 * Produces a coherent AmneziaWG parameter set whose junk decoy templates
 * (I1-I5) mimic real protocol traffic (QUIC Initial, TLS 1.3 ClientHello,
 * DTLS, SIP, DNS) instead of shapeless random bytes, so DPI sees plausible
 * UDP/443-like payloads. Template tags used here (<b 0x..>, <t>, <r N>,
 * <rc N>) are all supported by our pinned amneziawg-go parser
 * (device/obf.go obfBuilders).
 *
 * Header values are emitted as single uint32 numbers (the AWG 1.x
 * flavour of H1-H4), matching this fork's integer interface columns.
 */

export const CPS_PROFILES = [
  'quic_initial',
  'tls_client_hello',
  'dtls',
  'sip',
  'dns_query',
  'wireguard_noise',
] as const;

export type CpsProfile = (typeof CPS_PROFILES)[number];
export type CpsIntensity = 'low' | 'medium' | 'high';

const MTU = 1280;

/**
 * SNI pools (only the host LENGTH feeds the templates — the decoy body is
 * random characters of the same size, cf. <rc N>). A realistic pool makes
 * the length distribution look like traffic to well-known hosts.
 */
const HOST_POOLS: Record<string, string[]> = {
  quic_initial: [
    'yandex.net',
    'yastatic.net',
    'storage.yandexcloud.net',
    'dzen.ru',
    'vk.com',
    'mycdn.me',
    'userapi.com',
    'ok.ru',
    'mail.ru',
    'cdn.mail.ru',
    'avito.ru',
    'ozon.ru',
    'cdn1.ozone.ru',
    'wildberries.ru',
    'kinopoisk.ru',
    'rutube.ru',
    'sber.ru',
    'sbp.ru',
    'tbank.ru',
    'vtb.ru',
    'alfabank.ru',
    'gosuslugi.ru',
    'mos.ru',
    'cbr.ru',
    'gcore.com',
    'cdn.gcore.com',
    'bunny.net',
    'b-cdn.net',
    'cdn77.com',
    'fastly.net',
    'a.ssl.fastly.net',
    'cloudfront.net',
    'd1.awsstatic.com',
    'msedge.net',
    'cdn.office.net',
    'live.com',
    'office.com',
    'icloud.com',
    'cdn-apple.com',
    'mzstatic.com',
    'akamaiedge.net',
    'github.com',
    'cdn.jsdelivr.net',
    'registry.npmjs.org',
    'pypi.org',
    'steamcontent.com',
    'spotify.com',
    'wikipedia.org',
    'upload.wikimedia.org',
    'zoom.us',
  ],
  tls_client_hello: [
    'yandex.ru',
    'yandex.net',
    'yastatic.net',
    'dzen.ru',
    'music.yandex.ru',
    'vk.com',
    'mycdn.me',
    'ok.ru',
    'mail.ru',
    'avito.ru',
    'ozon.ru',
    'wildberries.ru',
    'kinopoisk.ru',
    'ivi.ru',
    'rutube.ru',
    'premier.one',
    'okko.tv',
    'russia.tv',
    '1tv.ru',
    'sberbank.ru',
    'online.sberbank.ru',
    'tbank.ru',
    'vtb.ru',
    'alfabank.ru',
    'gazprombank.ru',
    'sovcombank.ru',
    'kaspersky.ru',
    'drweb.ru',
    'gosuslugi.ru',
    'esia.gosuslugi.ru',
    'nalog.ru',
    'mts.ru',
    'beeline.ru',
    'megafon.ru',
    'rostelecom.ru',
    'selectel.ru',
    'timeweb.cloud',
    'reg.ru',
    'nic.ru',
    'mvideo.ru',
    'dns-shop.ru',
    'lamoda.ru',
    'hh.ru',
    '2gis.ru',
    'championat.com',
    'rambler.ru',
    'github.com',
    'wikipedia.org',
    'cloudflare.com',
    'digicert.com',
  ],
  dtls: [
    'meet.google.com',
    'meet.jit.si',
    'api.deepsyncrelays.com',
    'meet.jitsi.net',
    'telegram.org',
    'api.telegram.org',
    'cdn1.telegram-cdn.org',
    'discord.com',
    'discordapp.com',
    'gateway.discord.gg',
    'web.whatsapp.com',
    'mmwhatsapp.faeb5313.sslip.io',
    'signal.org',
    'cdn.signal.org',
    'zoom.us',
    'zoomgov.com',
    'web.ciscospark.com',
    'whereby.com',
    'whereby.com',
    'vsco.co',
    'msteams.msocdn.com',
    'teams.cdn.office.net',
    'skype.com',
    'viber.com',
    'cloud.viber.com',
  ],
  sip: [
    'sip2sip.info',
    'sip.linphone.org',
    'sip.voice.online',
    'pbx.eskaze.fr',
    'sip.hitme.net',
    'proxy01.sipphone.com',
    'sipgate.de',
    'sipnet.ru',
    'silently.ru',
    'siplec.com',
    'novotelecom.ru',
    'ozon.tel',
    'sip.telecity.ru',
    'mts.ru',
    'tinkoff.ru',
    'mango-office.ru',
    'online.mango-office.ru',
  ],
  dns_query: [
    'google.com',
    'youtube.com',
    'facebook.com',
    'instagram.com',
    'wikipedia.org',
    'yandex.ru',
    'vk.com',
    'github.com',
    'amazon.com',
    'microsoft.com',
    'apple.com',
    'netflix.com',
    'discord.com',
    'telegram.org',
    'rutube.ru',
    'ozon.ru',
    'avito.ru',
    'gosuslugi.ru',
  ],
};

function rnd(a: number, b: number): number {
  return randomInt(a, b + 1);
}

function rh(n: number): string {
  return randomBytes(n).toString('hex');
}

function hexPad(value: number, byteLen: number): string {
  const mask = (1n << (BigInt(byteLen) * 8n)) - 1n;
  return (BigInt(value) & mask).toString(16).padStart(byteLen * 2, '0');
}

function assertEvenHex(hex: string, label: string): string {
  if (hex.length % 2 !== 0) {
    throw new Error(`odd hex length in ${label}: ${hex.length}`);
  }
  return hex;
}

function splitPad(n: number, tag = 'r'): string {
  if (n <= 0) return '';
  let out = '';
  let remaining = n;
  while (remaining > 1000) {
    out += `<${tag} 1000>`;
    remaining -= 1000;
  }
  if (remaining > 0) out += `<${tag} ${remaining}>`;
  return out;
}

/** fill up to a plausible packet size (browser-fingerprint tables omitted) */
function calcPadding(headerB: number, extraB: number, iv: number): number {
  return Math.max(0, Math.min(rnd(10, 40) * iv, 200, MTU - headerB - extraB));
}

function alignTo128(n: number): number {
  return Math.ceil(n / 128) * 128;
}

function getHost(poolKey: string, customHost: string): string {
  const custom = customHost.trim();
  if (custom !== '') return custom;
  const pool = HOST_POOLS[poolKey] ?? HOST_POOLS.quic_initial ?? [];
  return pool[rnd(0, pool.length - 1)] ?? 'example.com';
}

function mkQuicInitial(poolKey: string, iv: number, host: string): string {
  const dcid = rnd(8, 20);
  const scid = rnd(0, 20);
  const tokenLen = rnd(0, 1) === 0 ? 0 : rnd(8, 32);
  const sniRc = Math.min(host.length + rnd(0, 6), 64);

  const hex = assertEvenHex(
    hexPad(0xc0 | rnd(0, 3), 1) +
      '00000001' +
      hexPad(dcid, 1) +
      rh(dcid) +
      hexPad(scid, 1) +
      rh(scid) +
      hexPad(tokenLen, 1) +
      rh(tokenLen) +
      rh(4),
    'mk_quic_i'
  );

  const headerB = hex.length / 2;
  const pad = calcPadding(headerB, sniRc + 4, iv);
  return `<b 0x${hex}><rc ${sniRc}><t>${splitPad(pad)}`;
}

function mkTls(iv: number, host: string): string {
  const sniExt = 2 + 2 + 2 + 1 + 2 + host.length;
  const sniRc = Math.min(sniExt, 64);
  const baseLen = rnd(300, 550);
  const recLen = alignTo128(baseLen); // Chromium-style record alignment
  const hsLen = recLen - rnd(4, 9);

  const hex = assertEvenHex(
    '160301' + hexPad(recLen, 2) + '01' + hexPad(hsLen, 3) + '0303' + rh(32),
    'mk_tls'
  );

  const rLen = Math.min(
    rnd(20, 60) * iv,
    300,
    Math.max(0, MTU - 44 - sniRc - 4)
  );
  return `<b 0x${hex}><rc ${sniRc}>${splitPad(rLen)}<t>`;
}

function mkNoise(iv: number): string {
  const rcLen = rnd(4, 12);
  const headerB = 148; // Noise_IK initiation is strictly 148 bytes
  const pad = Math.min(
    rnd(10, 40) * iv,
    200,
    Math.max(0, MTU - headerB - rcLen - 4)
  );
  return (
    `<b 0x01000000${rh(4)}>` +
    `<b 0x${rh(32)}>` +
    `<b 0x${rh(48)}>` +
    `<b 0x${rh(28)}>` +
    `<b 0x${rh(32)}>` +
    `${splitPad(pad)}<t><rc ${rcLen}>`
  );
}

function mkDtls(iv: number, host: string): string {
  const fragLen = rnd(100, 300);
  const sniRc = Math.min(host.length + rnd(2, 8), 60);

  const hex = assertEvenHex(
    '16' +
      'fefd' +
      hexPad(rnd(0, 255), 2) +
      rh(6) +
      hexPad(fragLen, 2) +
      '01' +
      rh(6) +
      'fefd0000' +
      rh(4) +
      rh(32),
    'mk_dtls'
  );

  const headerB = hex.length / 2;
  const pad = calcPadding(headerB, sniRc + 4, iv);
  return `<b 0x${hex}><rc ${sniRc}><t>${splitPad(pad)}`;
}

function mkSip(iv: number, host: string): string {
  const hostHex = Buffer.from(host, 'ascii').toString('hex');
  const hex = assertEvenHex(
    '524547495354455220736970' + '3a' + hostHex + '20' + rh(4),
    'mk_sip'
  );

  const headerB = hex.length / 2;
  const rcVal = Math.min(host.length + rnd(8, 24) * iv, 150);
  const rLen = Math.min(
    rnd(5, 30) * iv,
    120,
    Math.max(0, MTU - headerB - rcVal - 4)
  );
  return `<b 0x${hex}><rc ${rcVal}><t>${splitPad(rLen)}`;
}

function mkDns(iv: number, host: string): string {
  let qname = '';
  for (const label of host.split('.')) {
    qname +=
      hexPad(label.length, 1) + Buffer.from(label, 'ascii').toString('hex');
  }
  qname += '00';

  const dnsHex =
    rh(2) + // txid
    '0100' + // flags: standard query, RD
    '0001000000000000' + // qd=1 an=ns=ar=0
    qname +
    (iv % 2 === 0 ? '0001' : '001c') + // A or AAAA
    '0001';
  const hex = assertEvenHex(dnsHex, 'mk_dns');

  const headerB = hex.length / 2;
  const target = rnd(64, Math.min(512, MTU - 20));
  const rLen = Math.max(0, target - headerB);
  return `<b 0x${hex}>${splitPad(Math.min(rLen, 200))}<t>`;
}

/** shapeless filler decoys for the I2-I5 slots */
function mkEntropy(idx: number, iv: number): string {
  const isBig = rnd(1, 10) > 6;
  const baseLen = isBig ? rnd(200, 500) : rnd(4, 20);
  const rLen = Math.min(
    baseLen * iv,
    isBig ? 500 : 60,
    Math.max(0, MTU - 20 - 4)
  );
  const rcLen = rnd(4, 12);

  const t = '<t>';
  const r = splitPad(rLen);
  const rc = `<rc ${rcLen}>`;
  const b = iv >= 2 ? `<b 0x${rh(rnd(4, 8 * iv))}>` : '';
  const b2 = iv >= 3 ? `<b 0x${rh(rnd(2, 4))}>` : '';

  const patterns = [
    b + r + t + rc,
    t + b + r + rc,
    rc + b + r + t,
    t + r + rc + b,
    r + rc + b + t,
    b2 + t + r + b + rc,
    r + t + b2 + rc + b,
    b + b2 + t + rc + r,
  ];
  return (
    patterns[(idx + rnd(0, patterns.length - 1)) % patterns.length] || '<r 10>'
  );
}

function decoyFor(profile: CpsProfile, iv: number, host: string): string {
  switch (profile) {
    case 'quic_initial':
      return mkQuicInitial('quic_initial', iv, host);
    case 'tls_client_hello':
      return mkTls(iv, host);
    case 'dtls':
      return mkDtls(iv, host);
    case 'sip':
      return mkSip(iv, host);
    case 'dns_query':
      return mkDns(iv, host);
    case 'wireguard_noise':
      return mkNoise(iv);
  }
}

export type CpsParams = {
  jc: number;
  jmin: number;
  jmax: number;
  s1: number;
  s2: number;
  s3: number;
  s4: number;
  h1: number;
  h2: number;
  h3: number;
  h4: number;
  i1: string;
  i2: string;
  i3: string;
  i4: string;
  i5: string;
};

export type CpsOptions = {
  intensity?: CpsIntensity;
  host?: string;
  mimicAll?: boolean;
};

/**
 * Generate a full coherent parameter set for the profile. Header values
 * stay in the four non-overlapping base bands (100M / 1.2G / 2.4G / 3.6G),
 * so H1-H4 are unique and within uint32 like our interface schema demands.
 */
export function genCpsProfile(
  profile: CpsProfile,
  opts: CpsOptions = {}
): CpsParams {
  const intensity = opts.intensity ?? 'medium';
  const iv = { low: 1, medium: 2, high: 3 }[intensity];
  const host = opts.host ?? '';
  const mimicAll = opts.mimicAll ?? false;

  // magic headers — single values in the base bands
  const h1 = 100_000_000 + rnd(0, 4_000_000);
  const h2 = 1_200_000_000 + rnd(0, 100_000_000);
  const h3 = 2_400_000_000 + rnd(0, 100_000_000);
  const h4 = 3_600_000_000 + rnd(0, 150_000_000);

  // size prefixes, avoiding the structural collisions amneziawg-go dislikes
  const s1 = rnd(1, 150);
  let s2 = rnd(1, 150);
  while (s2 === s1 + 56) s2 = rnd(1, 150);
  let s3 = rnd(1, 64);
  let attempts = 0;
  while ((s3 === s1 + 56 || s3 === s2 + 92) && attempts < 10) {
    s3 = rnd(1, 64);
    attempts++;
  }
  const s4 = rnd(1, 32);

  // junk train
  let jc = 4 + rnd(-1, 1);
  jc = Math.max(1, Math.min(15, jc));
  const jminRanges: Record<CpsIntensity, [number, number]> = {
    low: [64, 256],
    medium: [128, 512],
    high: [256, 768],
  };
  const jmaxRanges: Record<CpsIntensity, [number, number]> = {
    low: [256, 512],
    medium: [512, 1024],
    high: [768, 1280],
  };
  const [jminLo, jminHi] = jminRanges[intensity];
  const [jmaxLo, jmaxHi] = jmaxRanges[intensity];
  const jmin = rnd(jminLo, jminHi);
  let jmax = rnd(jmaxLo, jmaxHi);
  if (jmax < jmin + 64) jmax = jmin + 64 + rnd(64, 256);

  const i1 = decoyFor(profile, iv, getHost(profile, host));
  const i = (slot: number) =>
    mimicAll
      ? decoyFor(profile, iv, getHost(profile, host))
      : mkEntropy(slot, iv);

  return {
    jc,
    jmin,
    jmax,
    s1,
    s2,
    s3,
    s4,
    h1,
    h2,
    h3,
    h4,
    i1,
    i2: i(1),
    i3: i(2),
    i4: i(3),
    i5: i(4),
  };
}

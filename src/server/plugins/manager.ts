// explicit import: Nitro auto-import works at runtime but fails typecheck
// (same trap as maybeNotify in WireGuard.ts)
import {
  startTelegramBotCommands,
  stopTelegramBotCommands,
} from '../utils/telegramBot';

export default defineNitroPlugin((nitroApp) => {
  console.log(`====================================================`);
  console.log(`    awg-easy - https://github.com/fast-iq/awg-easy    `);
  console.log(`====================================================`);
  console.log(`| awg-easy:  ${RELEASE.padEnd(38)} |`);
  console.log(`| Node:     ${process.version.padEnd(38)} |`);
  console.log(`| Platform: ${process.platform.padEnd(38)} |`);
  console.log(`| Arch:     ${process.arch.padEnd(38)} |`);
  console.log(`====================================================`);
  // inbound bot commands (/online) — self-gating: idles until a Telegram
  // bot token + chat are configured in Admin -> General
  startTelegramBotCommands();
  nitroApp.hooks.hook('close', async () => {
    console.log('Shutting down');
    stopTelegramBotCommands();
    await WireGuard.Shutdown();
  });
});

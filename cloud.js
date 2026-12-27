/**
 * تشغيل سحابي — كوبري Interakt → نفس حسبة وردود البوت الأصلي
 * npm run cloud
 */
require("./lib/load-env").loadEnvFile();
process.env.CLOUD = "1";

const { startServer, PORT, HOST } = require("./server");
const interakt = require("./lib/interakt-client");
const { logOwnerControlBanner } = require("./lib/owner-remote-control");
const { autoRestoreOnBootIfEmpty } = require("./lib/interakt-sync");

console.log("");
console.log("============================================");
console.log("  Cloud — Majed (original calc + Interakt)");
console.log(`  Listening ${HOST}:${PORT}`);
console.log("  Calc:           handlers + calculations.js");
console.log("  Bridge:         POST /webhooks/interakt");
console.log(
  "  Interakt send:  ",
  interakt.isConfigured()
    ? `ON (mode ${interakt.getConfig().sendMode})`
    : "MISSING INTERAKT_API_KEY"
);
console.log("  Admin / portal: GET  /");
try {
  const { getApplicationGuide } = require("./lib/application-guide");
  const guide = getApplicationGuide();
  console.log(
    "  Application guide:",
    guide
      ? guide.publicUrl || "FILE OK — set PUBLIC_BASE_URL or RENDER_EXTERNAL_URL"
      : "MISSING public/media/electronic-application-steps.mp4"
  );
} catch (err) {
  console.log("  Application guide:  ", err.message);
}
logOwnerControlBanner(" ");
try {
  const autoReplyControl = require("./lib/auto-reply-control");
  if (autoReplyControl.isServiceHeld()) {
    console.log(
      "  إيقاف مؤقت:     ",
      autoReplyControl.holdReason(),
      "— لا ردود ولا متابعات"
    );
  }
} catch (_) {}
console.log("============================================");
console.log("");

startServer({ openAdminBrowser: false });
autoRestoreOnBootIfEmpty();

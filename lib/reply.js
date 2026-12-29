/**
 * إرسال آمن للرد — نص أو أزرار/قائمة عبر Interakt عند التوفر.
 * linkPreview: false + فصل الرابط لمنع صورة المعاينة من الموقع.
 */
const { getWhatsAppClient } = require("./whatsapp-client");
const { markBotOutbound } = require("./bot-outbound-guard");
const { customerOptionLine } = require("./interactive-menu");
const { buildMenuPollSpec, rememberMenuPoll } = require("./menu-poll");
const { getApplicationGuide } = require("./application-guide");
const { rememberOutbound } = require("./last-outbound");

/** اختبارات فقط — في التشغيل يُستخدم Poll من whatsapp-web.js */
let pollFactory = null;

function setPollFactory(factory) {
  pollFactory = typeof factory === "function" ? factory : null;
}

function createPollMessage(question, options) {
  if (pollFactory) return pollFactory(question, options);
  const { Poll } = require("whatsapp-web.js");
  return new Poll(question, options, { allowMultipleAnswers: false });
}

const SEND_OPTIONS = { linkPreview: false };

function suppressUrlPreview(text) {
  return String(text)
    .replace(/(https?:\/\/)/gi, "$1\u200B")
    .replace(/(www\.)/gi, "www.\u200B");
}

function menuToText(menu) {
  if (!menu) return "";
  const lines = [];
  const body = String(menu.body || "").trim();
  if (body) lines.push(body);
  const items =
    menu.kind === "buttons"
      ? menu.buttons || []
      : menu.kind === "list"
        ? menu.rows || []
        : [];
  const optionLines = [];
  items.forEach((item, i) => {
    const line = customerOptionLine(item, i);
    if (line) optionLines.push(line);
  });
  if (optionLines.length) {
    if (lines.length) lines.push("");
    lines.push(...optionLines);
  }
  return lines.join("\n").trim();
}

function interactiveMayAlreadyBeDelivered(err) {
  const msg = String(err?.message || "");
  return Number(err?.status) === 408 || /timeout/i.test(msg);
}

function noteOutbound(result, body, from) {
  try {
    markBotOutbound(result, body);
  } catch (_) {
    /* ignore */
  }
  try {
    rememberOutbound(from, body);
  } catch (_) {
    /* ignore */
  }
}

async function sendPlain(msg, text) {
  const body = suppressUrlPreview(text);

  try {
    const sent = await msg.reply(body, undefined, SEND_OPTIONS);
    noteOutbound(sent, body, msg.from);
    return;
  } catch (firstError) {
    console.warn("reply عادي فشل، محاولة بديلة:", firstError.message);
  }

  try {
    const chat = await msg.getChat();
    const sent = await chat.sendMessage(body, SEND_OPTIONS);
    noteOutbound(sent, body, msg.from);
    return;
  } catch (secondError) {
    console.warn("sendMessage عبر getChat فشل:", secondError.message);
  }

  const chatId = msg.from;
  const waClient = msg.client || getWhatsAppClient();
  if (chatId && waClient) {
    const sent = await waClient.sendMessage(chatId, body, SEND_OPTIONS);
    noteOutbound(sent, body, msg.from);
    return;
  }

  throw new Error("تعذر إرسال الرد إلى العميل");
}

async function replyToMessage(msg, text) {
  await sendPlain(msg, text);
}

async function sendLocalMedia(msg, guide) {
  const { MessageMedia } = require("whatsapp-web.js");
  const media = MessageMedia.fromFilePath(guide.filePath);
  const options = { caption: guide.caption || undefined };

  try {
    const sent = await msg.reply(media, undefined, options);
    noteOutbound(sent, guide.caption);
    return sent;
  } catch (firstError) {
    console.warn("reply وسائط فشل، محاولة بديلة:", firstError.message);
  }

  try {
    const chat = await msg.getChat();
    const sent = await chat.sendMessage(media, options);
    noteOutbound(sent, guide.caption);
    return sent;
  } catch (secondError) {
    console.warn("sendMessage وسائط عبر getChat فشل:", secondError.message);
  }

  const chatId = msg.from;
  const waClient = msg.client || getWhatsAppClient();
  if (chatId && waClient) {
    const sent = await waClient.sendMessage(chatId, media, options);
    noteOutbound(sent, guide.caption);
    return sent;
  }

  throw new Error("تعذر إرسال فيديو خطوات التقديم");
}

/**
 * يرسل فيديو خطوات التقديم بعد رابط التقديم.
 * فشل الفيديو لا يلغي رسالة الرابط التي وصلت قبله.
 */
async function replyApplicationGuide(msg) {
  const guide = getApplicationGuide();
  if (!guide) {
    console.warn("[guide] ملف خطوات التقديم غير موجود");
    return { ok: false, skipped: true };
  }

  try {
    if (typeof msg.sendMedia === "function") {
      const sent = await msg.sendMedia(guide);
      noteOutbound(sent, guide.caption);
      return { ok: true, mode: "adapter" };
    }
    await sendLocalMedia(msg, guide);
    return { ok: true, mode: "local" };
  } catch (err) {
    console.warn("[guide] تعذر إرسال خطوات التقديم:", err.message);
    return { ok: false, error: err.message };
  }
}

function canSendLocalPoll(msg) {
  if (!msg || typeof msg.sendInteractive === "function") return false;
  if (typeof msg.reply !== "function") return false;
  return Boolean(msg.client || getWhatsAppClient());
}

/**
 * واتساب ويب لا يرسل أزرار الرد الرسمية. الاستطلاع يظهر كخيارات تُضغط.
 */
async function trySendLocalPoll(msg, menu) {
  if (!canSendLocalPoll(msg)) return false;
  const spec = buildMenuPollSpec(menu);
  if (!spec) return false;

  let poll;
  try {
    poll = createPollMessage(spec.question, spec.options);
  } catch (err) {
    console.warn("[menu] تعذر بناء الاختيار القابل للضغط:", err.message);
    return false;
  }

  try {
    const sent = await msg.reply(poll);
    rememberMenuPoll(sent, spec, msg.from);
    noteOutbound(sent, menuToText(menu), msg.from);
    console.log(
      "[menu] خيارات قابلة للضغط:",
      spec.options.length,
      "|",
      msg.from || "-"
    );
    return true;
  } catch (err) {
    console.warn("[menu] فشل الاختيار القابل للضغط، نص بديل:", err.message);
    return false;
  }
}

/**
 * إرسال قائمة اختيارات كأزرار أو قائمة واتساب (Interakt / Meta).
 * على واتساب ويب المحلي تُرسل كخيارات تُضغط، ثم نص مرقّم إذا فشل ذلك.
 */
async function replyMenu(msg, menu, options = {}) {
  if (!menu) return;
  const interactiveOnly = Boolean(options && options.interactiveOnly);
  const text = menuToText(menu);

  if (typeof msg.sendInteractive === "function") {
    try {
      const sent = await msg.sendInteractive(menu);
      noteOutbound(sent, text, msg.from);
      return;
    } catch (err) {
      console.warn(
        interactiveMayAlreadyBeDelivered(err)
          ? "[menu] مهلة التفاعلي، بدون نص مكرر:"
          : "[menu] فشل التفاعلي، نص بديل:",
        err.message,
        err.data ? JSON.stringify(err.data) : ""
      );
      if (interactiveMayAlreadyBeDelivered(err)) {
        noteOutbound(null, text, msg.from);
      }
      if (interactiveOnly || interactiveMayAlreadyBeDelivered(err)) return;
    }
  }

  if (await trySendLocalPoll(msg, menu)) return;
  if (interactiveOnly) return;

  await sendPlain(msg, text);
}

module.exports = {
  replyToMessage,
  replyApplicationGuide,
  replyMenu,
  menuToText,
  suppressUrlPreview,
  setPollFactory,
};

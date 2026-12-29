/**
 * آخر سؤال أرسله البوت لكل محادثة.
 * واتساب يقتبس نص السؤال عند ضغط الزر، وإنترأكت قد يمرّر هذا الاقتباس
 * كأنه رد العميل فيعيد البوت نفس الأزرار ثم يعالج الاختيار الحقيقي.
 */
const { normalizeText } = require("./validators");

const TTL_MS = 10 * 60 * 1000;
/** @type {Map<string, { text: string, at: number }>} */
const lastByChat = new Map();

function chatKey(from) {
  return String(from || "").trim();
}

function normalizePrompt(text) {
  return normalizeText(String(text || ""))
    .replace(/[؟?!:：.،,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function rememberOutbound(from, text) {
  const key = chatKey(from);
  const body = String(text || "").trim();
  if (!key || !body) return;
  lastByChat.set(key, { text: body, at: Date.now() });
  if (lastByChat.size <= 500) return;
  const cutoff = Date.now() - TTL_MS;
  for (const [id, row] of lastByChat) {
    if (row.at < cutoff) lastByChat.delete(id);
  }
}

function isEchoOfLastOutbound(from, text) {
  const key = chatKey(from);
  const inbound = normalizePrompt(text);
  if (!key || !inbound) return false;
  const row = lastByChat.get(key);
  if (!row || Date.now() - row.at > TTL_MS) return false;

  const outbound = normalizePrompt(row.text);
  if (!outbound) return false;
  if (inbound === outbound) return true;

  const firstLine = normalizePrompt(String(row.text).split("\n")[0] || "");
  return Boolean(firstLine) && inbound === firstLine;
}

function clearOutbound(from) {
  lastByChat.delete(chatKey(from));
}

module.exports = {
  rememberOutbound,
  isEchoOfLastOutbound,
  clearOutbound,
};

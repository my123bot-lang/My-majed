/**
 * إدارة الجلسات — عميل واحد = جلسة واحدة في الذاكرة.
 *
 * الحالات:
 * - sessions[from]     : محادثة نشطة (step + data)
 * - closedUsers[from]  : انتهت (نجاح أو رفض) — لا رد إلا إعادة محاولة واحدة
 * - retryUsed[from]    : استُخدمت إعادة التقييم بعد الرفض
 * - lastMessageTime    : حماية سبام (تأخير بين الرسائل)
 *
 * مستقبلاً: استبدال هذا الملف بطبقة DB دون تغيير واجهة الدوال العامة.
 */
const fs = require("fs");
const path = require("path");
const CONFIG = require("../config");
const messages = require("./messages");
const callStats = require("./call-stats");
const customerLeads = require("./customer-leads");

const STORE_PATH = path.join(__dirname, "..", "data", "sessions-store.json");

/** @type {Record<string, object>} */
const sessions = {};

/** @type {Record<string, { type: 'success'|'rejected', retryAllowed: boolean, postCloseCount?: number }>} */
const closedUsers = {};

/** @type {Record<string, boolean>} */
const retryUsed = {};

/** @type {Record<string, number>} */
const lastMessageTime = {};

/** آخر أمر بدء (مرحبا/هلا/1…) — منفصل عن الرسائل العادية حتى لا تبلعها رسالة معاد توجيهها */
/** @type {Record<string, number>} */
const lastCommandTime = {};

/** آخر رسالة قُبلت داخل جلسة مفتوحة — نمنع تكرار نفس النص في نفس الخطوة فقط */
/** @type {Record<string, { at: number, step: string, text: string }>} */
const lastAccepted = {};

const { spamDelayMs, resetKeywords, rateLimitCleanupHours, postCloseMenuThreshold } =
  CONFIG.session;

function persist() {
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    const tmp = STORE_PATH + ".tmp";
    fs.writeFileSync(
      tmp,
      JSON.stringify({ sessions, closedUsers, retryUsed })
    );
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.warn("[session] تعذر حفظ الجلسة:", err.message);
  }
}

function loadStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
    if (raw && typeof raw.sessions === "object" && raw.sessions) {
      Object.assign(sessions, raw.sessions);
    }
    if (raw && typeof raw.closedUsers === "object" && raw.closedUsers) {
      Object.assign(closedUsers, raw.closedUsers);
    }
    if (raw && typeof raw.retryUsed === "object" && raw.retryUsed) {
      Object.assign(retryUsed, raw.retryUsed);
    }
  } catch (err) {
    console.warn("[session] تعذر قراءة الجلسات:", err.message);
  }
}

function startSession(from) {
  const { getCurrentWaAccountId } = require("./current-wa-account");
  const waAccountId = getCurrentWaAccountId() || null;
  sessions[from] = {
    step: "inquiry_type",
    chatId: from,
    whatsappNumber: null,
    phoneDisplay: null,
    waAccountId,
  };
  callStats.recordConversationStart();
  persist();
}

function ensureSessionWaAccount(session) {
  if (!session) return;
  const { getCurrentWaAccountId } = require("./current-wa-account");
  const id = getCurrentWaAccountId();
  if (id) session.waAccountId = id;
}

function getSession(from) {
  return sessions[from] || null;
}

function isClosed(from) {
  return Boolean(closedUsers[from]);
}

function getClosedState(from) {
  return closedUsers[from] || null;
}

/**
 * إغلاق بعد قبول — لا إعادة محاولة.
 */
function closeSuccess(from) {
  const session = sessions[from];
  customerLeads.recordSuccess(from, session);
  closedUsers[from] = { type: "success", retryAllowed: false, postCloseCount: 0 };
  delete sessions[from];
  callStats.recordOutcome("success");
  persist();
}

/**
 * إغلاق بعد رفض — إعادة محاولة واحدة فقط إن لم تُستخدم سابقاً.
 * @returns {string} نص الرسالة للعميل
 */
function closeRejected(from) {
  const session = sessions[from];
  const hasUsedRetry = retryUsed[from] === true;

  const reasonKey = session?.rejectReason || null;

  if (hasUsedRetry) {
    customerLeads.recordRejected(from, session);
    closedUsers[from] = { type: "rejected", retryAllowed: false };
    delete sessions[from];
    callStats.recordOutcome("rejected");
    persist();
    return messages.notQualifiedFinalMessage(reasonKey);
  }

  customerLeads.recordRejected(from, session);
  closedUsers[from] = { type: "rejected", retryAllowed: true };
  delete sessions[from];
  callStats.recordOutcome("rejected");
  persist();
  return messages.notQualifiedWithRetryMessage(reasonKey);
}

/** إغلاق بعد رفض — بدون رسالة إضافية (مثلاً رفض عرض عقاري+شخصي) */
function closeRejectedFinal(from) {
  const session = sessions[from];
  customerLeads.recordRejected(from, session);
  closedUsers[from] = { type: "rejected", retryAllowed: false };
  delete sessions[from];
  callStats.recordOutcome("rejected");
  persist();
}

/**
 * إعادة ضبط كاملة (أمر reset من العميل أو الدعم).
 */
function clearSession(from) {
  delete sessions[from];
  delete closedUsers[from];
  delete retryUsed[from];
  delete lastMessageTime[from];
  delete lastCommandTime[from];
  persist();
}

/**
 * كل مفاتيح الهوية المعروفة لجلسة/محادثة — لمطابقة @lid مع رقم الجوال.
 * @param {string} chatId
 * @returns {string[]}
 */
function collectIdentityKeys(chatId) {
  const keys = [];
  const push = (value) => {
    if (value != null && String(value).trim()) keys.push(String(value).trim());
  };
  push(chatId);
  const session = sessions[chatId];
  if (session) {
    push(session.chatId);
    push(session.whatsappNumber);
    push(session.phoneDisplay);
  }
  return keys;
}

/**
 * يجد كل مفاتيح الجلسات التي تطابق أيًا من المفاتيح المعطاة (بعد توسيع الصيغ).
 * مهم قبل stop: نجمع @lid ورقم الجوال معًا ثم نمسح الجلسات.
 * @param {...(string|null|undefined)} seedKeys
 * @returns {string[]}
 */
function findRelatedIdentityKeys(...seedKeys) {
  const autoReplyControl = require("./auto-reply-control");
  const lookup = new Set(autoReplyControl.expandChatKeys(...seedKeys));
  if (!lookup.size) return [];

  const related = new Set();
  for (const k of lookup) related.add(k);

  const consider = (chatId, session) => {
    const sessionKeys = autoReplyControl.expandChatKeys(
      chatId,
      session?.chatId,
      session?.whatsappNumber,
      session?.phoneDisplay
    );
    if (!sessionKeys.some((k) => lookup.has(k))) return;
    for (const k of sessionKeys) {
      related.add(k);
      lookup.add(k);
    }
  };

  for (const [chatId, session] of Object.entries(sessions)) {
    consider(chatId, session);
  }

  return [...related];
}

/**
 * يمسح كل الجلسات المطابقة لأي من المفاتيح (مثلاً بعد stop من المالك).
 * @param {...(string|null|undefined)} seedKeys
 * @returns {string[]} المفاتيح المرتبطة التي وُجدت
 */
function clearSessionsMatching(...seedKeys) {
  const autoReplyControl = require("./auto-reply-control");
  const related = findRelatedIdentityKeys(...seedKeys);
  const lookup = new Set(related);
  const toClear = [];

  for (const chatId of Object.keys(sessions)) {
    const expanded = autoReplyControl.expandChatKeys(
      ...collectIdentityKeys(chatId)
    );
    if (expanded.some((k) => lookup.has(k))) toClear.push(chatId);
  }
  for (const chatId of Object.keys(closedUsers)) {
    if (lookup.has(chatId) || toClear.includes(chatId)) toClear.push(chatId);
  }

  for (const id of new Set(toClear)) clearSession(id);
  return related;
}

function resetUser(from) {
  clearSession(from);
  startSession(from);
}

/**
 * إعادة تقييم بعد رفض — مرة واحدة عند إرسال "1".
 */
function tryRetry(from) {
  const closed = closedUsers[from];
  if (!closed || closed.type !== "rejected" || !closed.retryAllowed) {
    return false;
  }

  retryUsed[from] = true;
  delete closedUsers[from];
  startSession(from);
  return true;
}

/**
 * بعد إتمام التقديم (رابط / فرع) — عدّ رسائل العميل قبل إعادة القائمة.
 * @returns {{ shouldRestart: boolean, count: number, threshold: number }}
 */
function handlePostSuccessMessage(from) {
  const closed = closedUsers[from];
  if (!closed || closed.type !== "success") {
    return { shouldRestart: true, count: 0, threshold: postCloseMenuThreshold || 5 };
  }

  closed.postCloseCount = (closed.postCloseCount || 0) + 1;
  const threshold = Math.max(1, Number(postCloseMenuThreshold) || 5);
  return {
    shouldRestart: closed.postCloseCount >= threshold,
    count: closed.postCloseCount,
    threshold,
  };
}

/** توحيد أشكال العربية الشائعة لمقارنة أوامر الإعادة */
function normalizeResetKeyword(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ");
}

function isResetCommand(text) {
  const { normalizeText } = require("./validators");
  const normalized = normalizeResetKeyword(normalizeText(text));
  if (!normalized) return false;
  const keywords = Array.isArray(resetKeywords) ? resetKeywords : [];
  return keywords.some((kw) => normalizeResetKeyword(kw) === normalized);
}

function isStartCommandText(text) {
  const { isPoliteGreeting, matchesStartKeyword } = require("./validators");
  const { restartKeywords: restart, menuStartKeywords: menuStart } =
    CONFIG.session;
  if (isPoliteGreeting(text)) return true;
  if (matchesStartKeyword(text, restart || [])) return true;
  if (matchesStartKeyword(text, menuStart || [])) return true;
  return isResetCommand(text);
}

/**
 * حماية سبام.
 * داخل الجلسة: لا نسقط إجابة جديدة. نسقط فقط تكرار نفس النص في نفس الخطوة
 * (نقرة مزدوجة). اختيار «تمويل شخصي» أو راتب بعد التحية كان يُحذف خلال 1.2 ثانية
 * فيسكت البوت.
 * بلا جلسة: كلمة البدء لا تسقط بسبب رسالة عادية قبلها (مثل رسالة معاد توجيهها).
 * @param {string} [text]
 * @returns {boolean} true إذا يجب تجاهل الرسالة
 */
/**
 * ضغطة الزر قد تصل مرتين: مرة بعنوان الزر ومرة بعد تغيّر الخطوة.
 * نتجاهل تكرار نفس عنوان الزر إذا لم يعد جواباً صالحاً للخطوة الحالية.
 * نعم/لا والأرقام تُستثنى لأنها تتكرر بين الأسئلة.
 */
function isStaleRepeatedAnswer(from, text) {
  const session = sessions[from];
  if (!session) return false;
  const prev = lastAccepted[from];
  if (!prev) return false;

  const { normalizeText, isYes, isNo } = require("./validators");
  const key = normalizeText(String(text || "")).trim();
  if (!key || prev.text !== key) return false;
  if (Date.now() - prev.at > 4000) return false;
  if (prev.step === String(session.step || "")) return false;
  if (isYes(key) || isNo(key)) return false;
  if (/^\d+([.,]\d+)?$/.test(key)) return false;
  return true;
}

function noteAcceptedAnswer(from, text) {
  const session = sessions[from];
  if (!session) return;
  const { normalizeText } = require("./validators");
  const key = normalizeText(String(text || "")).trim();
  if (!key) return;
  lastAccepted[from] = {
    step: String(session.step || ""),
    text: key,
    at: Date.now(),
  };
}

function shouldThrottle(from, text) {
  const { normalizeText } = require("./validators");
  const now = Date.now();
  const session = sessions[from];

  if (session) {
    const step = String(session.step || "");
    const key = normalizeText(String(text || "")).trim();
    const prev = lastAccepted[from];
    if (
      prev &&
      key &&
      prev.step === step &&
      prev.text === key &&
      now - prev.at < spamDelayMs
    ) {
      return true;
    }
    lastAccepted[from] = { step, text: key, at: now };
    lastMessageTime[from] = now;
    pruneStaleRateLimits(now);
    return false;
  }

  // مرحبا / هلا / السلام عليكم / 1 لا تسقط بسبب رسالة سابقة ليست أمراً
  if (isStartCommandText(text)) {
    const lastCmd = lastCommandTime[from];
    if (lastCmd && now - lastCmd < spamDelayMs) {
      return true;
    }
    lastCommandTime[from] = now;
    lastMessageTime[from] = now;
    pruneStaleRateLimits(now);
    return false;
  }

  const last = lastMessageTime[from];

  if (last && now - last < spamDelayMs) {
    return true;
  }

  lastMessageTime[from] = now;
  pruneStaleRateLimits(now);
  return false;
}

/**
 * تنظيف ذاكرة rate-limit للمستخدمين غير النشطين (لا يؤثر على الجلسة المفتوحة).
 */
function pruneStaleRateLimits(now = Date.now()) {
  const maxAge = rateLimitCleanupHours * 60 * 60 * 1000;

  for (const [userId, timestamp] of Object.entries(lastMessageTime)) {
    if (sessions[userId] || closedUsers[userId]) continue;
    if (now - timestamp > maxAge) {
      delete lastMessageTime[userId];
      delete lastCommandTime[userId];
      delete lastAccepted[userId];
    }
  }
}

function findSessionByPhone(phone) {
  const { digitsOnly } = require("./contact-phone");
  const needle = digitsOnly(phone).replace(/^966/, "").replace(/^0+/, "");
  if (needle.length < 8) return null;
  const last9 = needle.slice(-9);
  for (const [chatId, session] of Object.entries(sessions)) {
    const candidates = [
      chatId,
      session?.whatsappNumber,
      session?.phoneDisplay,
      session?.chatId,
    ];
    const hit = candidates.some((c) => {
      const d = digitsOnly(c).replace(/^966/, "").replace(/^0+/, "");
      return d && (d === needle || d.endsWith(last9) || last9.endsWith(d.slice(-9)));
    });
    if (hit) return { chatId, session };
  }
  return null;
}

/** يربط رسالة وصلت بمعرّف آخر (@lid / صيغة رقم) بنفس جلسة الحسبة المفتوحة */
function adoptSession(from) {
  if (!from || sessions[from]) return sessions[from] || null;
  const found = findSessionByPhone(from);
  if (!found?.session) return null;
  sessions[from] = found.session;
  if (!found.session.chatId) found.session.chatId = from;
  persist();
  return found.session;
}

loadStore();

module.exports = {
  sessions,
  startSession,
  ensureSessionWaAccount,
  getSession,
  adoptSession,
  persist,
  findSessionByPhone,
  isClosed,
  getClosedState,
  closeSuccess,
  closeRejected,
  closeRejectedFinal,
  clearSession,
  collectIdentityKeys,
  findRelatedIdentityKeys,
  clearSessionsMatching,
  resetUser,
  tryRetry,
  handlePostSuccessMessage,
  isResetCommand,
  shouldThrottle,
  isStaleRepeatedAnswer,
  noteAcceptedAnswer,
};

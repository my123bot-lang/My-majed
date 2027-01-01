/**
 * اختبار: كلمات بدء القائمة (مرحبا/هلا/السلام عليكم/1) تُطابق كبداية للرسالة
 * لا نصاً مطابقاً بالكامل — عميل جديد يرسل "مرحبا كيفكم" أو "السلام عليكم"
 * كان يُتجاهل تماماً بدون رد. «1» يبقى تطابقاً حرفياً كاملاً حتى لا يُفهم
 * رقم طلب مثل 101234567 كأمر قائمة.
 * «السلام عليكم» يفتح القائمة لعميل جديد فقط — لا يعيد ضبط الحسبة وسط الجلسة.
 */
const assert = require("assert");
const { matchesStartKeyword, isPoliteGreeting, isHelloPing } = require("../lib/validators");
const CONFIG = require("../config");
const sessionStore = require("../lib/session");
const { handleIncomingMessage } = require("../lib/handlers");

const KEYWORDS = CONFIG.session.menuStartKeywords;
const RESTART = CONFIG.session.restartKeywords;

function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log("✓", msg);
}

ok(
  Array.isArray(KEYWORDS) && KEYWORDS.includes("السلام عليكم"),
  "السلام عليكم is a menu start keyword for new customers"
);
ok(
  Array.isArray(RESTART) && !RESTART.includes("السلام عليكم"),
  "السلام عليكم is not a mid-session restart keyword"
);
ok(matchesStartKeyword("مرحبا كيفكم", KEYWORDS), "مرحبا + extra words matches");
ok(matchesStartKeyword("هلا وغلا", KEYWORDS), "هلا + extra words matches");
ok(matchesStartKeyword("مرحبا", KEYWORDS), "exact مرحبا still matches");
ok(matchesStartKeyword("هلا", KEYWORDS), "exact هلا still matches");
ok(matchesStartKeyword("1", KEYWORDS), "exact 1 still matches");
ok(
  matchesStartKeyword("السلام عليكم", KEYWORDS),
  "السلام عليكم opens the menu for a new customer"
);
ok(
  matchesStartKeyword("السلام عليكم ورحمة الله وبركاته", KEYWORDS),
  "extended السلام عليكم opens the menu for a new customer"
);
ok(isPoliteGreeting("السلام عليكم"), "isPoliteGreeting: السلام عليكم");
ok(isPoliteGreeting("سلام"), "isPoliteGreeting: سلام");
ok(isPoliteGreeting("السلام"), "isPoliteGreeting: السلام");
ok(matchesStartKeyword("سلام", KEYWORDS), "سلام وحدها تفتح القائمة");
ok(matchesStartKeyword("السلام", KEYWORDS), "السلام وحدها تفتح القائمة");
ok(isPoliteGreeting("أهلا"), "isPoliteGreeting: أهلا");
ok(isHelloPing("الو"), "isHelloPing: الو");
ok(isHelloPing("الوووووو"), "isHelloPing: الوووووو");
ok(isHelloPing("ألو"), "isHelloPing: ألو");
ok(isHelloPing("هلو"), "isHelloPing: هلو");
ok(isHelloPing("الو السلام عليكم"), "isHelloPing: الو مع تحية بعدها");
ok(isPoliteGreeting("الوووووو"), "الوووووو تحية تفتح القائمة");
ok(!isHelloPing("الوان"), "الوان ليست تحية الو");
ok(!isHelloPing("الوالد"), "الوالد ليست تحية الو");
ok(!isPoliteGreeting("1"), "isPoliteGreeting does not treat 1 as a greeting");
ok(!matchesStartKeyword("101234567", KEYWORDS), "order number starting with 1 does NOT match");
ok(!matchesStartKeyword("10", KEYWORDS), "short numeric starting with 1 does NOT match");
ok(!matchesStartKeyword("كيف الحال", KEYWORDS), "unrelated text does not match");
ok(!matchesStartKeyword("", KEYWORDS), "empty text does not match");
ok(
  isPoliteGreeting("\u200Fسلام عليكم"),
  "leading RTL mark still matches سلام عليكم"
);
ok(
  matchesStartKeyword("\u200Fهلا", KEYWORDS),
  "leading RTL mark still matches هلا"
);
ok(matchesStartKeyword("\u200E1", KEYWORDS), "leading LTR mark still matches 1");
ok(matchesStartKeyword("هَلا", KEYWORDS), "diacritics still match هلا");
ok(matchesStartKeyword("مرحباً", KEYWORDS), "tanween still matches مرحبا");
ok(
  isPoliteGreeting("سلام  عليكم"),
  "extra spaces still match سلام عليكم"
);

function mockMsg(from, body) {
  const sent = { menus: [], texts: [] };
  const msg = {
    from,
    body,
    type: "chat",
    sendInteractive: async (menu) => {
      sent.menus.push(menu);
      return { ok: true };
    },
    reply: async (text) => {
      sent.texts.push(text);
    },
  };
  return { msg, sent };
}

(async () => {
  const from = "966501110001@c.us";
  sessionStore.clearSession(from);

  const salam = mockMsg(from, "السلام عليكم");
  const salamHandled = await handleIncomingMessage(salam.msg);
  ok(salamHandled === true, "السلام عليكم يفتح القائمة لعميل جديد");
  ok(salam.sent.menus.length >= 1, "تُرسل القائمة بعد السلام عليكم");
  ok(sessionStore.getSession(from), "تُفتح جلسة بعد السلام عليكم");

  sessionStore.clearSession(from);
  const welcome = mockMsg(from, "مرحبا");
  const welcomeHandled = await handleIncomingMessage(welcome.msg);
  ok(welcomeHandled === true, "مرحبا يفتح القائمة");
  ok(welcome.sent.menus.length >= 1, "تُرسل القائمة بعد مرحبا");

  sessionStore.clearSession(from);
  sessionStore.startSession(from);
  const session = sessionStore.getSession(from);
  session.step = "salary";
  session.jobCategory = "civilian";
  const salamMid = mockMsg(from, "السلام عليكم");
  const salamMidHandled = await handleIncomingMessage(salamMid.msg);
  ok(salamMidHandled === true, "السلام عليكم أثناء سؤال الراتب لا يُتجاهل");
  ok(
    sessionStore.getSession(from)?.step === "salary",
    "السلام عليكم وسط الحسبة لا يعيد القائمة الرئيسية"
  );
  ok(
    !salamMid.sent.menus.some((m) => String(m.body || "").includes("مانوع استفسارك")),
    "لا تُعاد القائمة الرئيسية بعد السلام عليكم وسط الحسبة"
  );
  sessionStore.clearSession(from);

  sessionStore.startSession(from);
  const atMenu = mockMsg(from, "السلام عليكم ورحمة الله");
  const atMenuHandled = await handleIncomingMessage(atMenu.msg);
  ok(atMenuHandled === true, "السلام عليكم على القائمة الرئيسية يعيد عرضها");
  ok(atMenu.sent.menus.length >= 1, "تُعاد القائمة إذا كان العميل على السؤال الأول");
  sessionStore.clearSession(from);

  const markedFrom = "966501110002@c.us";
  sessionStore.clearSession(markedFrom);
  const marked = mockMsg(markedFrom, "\u200Fسلام عليكم");
  const markedHandled = await handleIncomingMessage(marked.msg);
  ok(markedHandled === true, "سلام عليكم بعلامة اتجاه خفية يفتح القائمة");
  ok(marked.sent.menus.length >= 1, "تُرسل القائمة رغم علامة الاتجاه");
  sessionStore.clearSession(markedFrom);

  const burstFrom = "966501110003@c.us";
  sessionStore.clearSession(burstFrom);
  ok(
    sessionStore.shouldThrottle(burstFrom, "من طرف ابو تركي") === false,
    "الرسالة المعاد توجيهها تُعالج أولاً"
  );
  ok(
    sessionStore.shouldThrottle(burstFrom, "\u200Fهلا") === false,
    "هلا بعد رسالة معاد توجيهها لا تُحظر خلال ثانية"
  );
  ok(
    sessionStore.shouldThrottle(burstFrom, "مرحبا") === true,
    "كلمة بدء ثانية في نفس اللحظة تُحظر حتى لا تتكرر القائمة"
  );
  sessionStore.clearSession(burstFrom);

  const fastFrom = "966501110004@c.us";
  sessionStore.clearSession(fastFrom);
  sessionStore.startSession(fastFrom);
  const fastSession = sessionStore.getSession(fastFrom);
  fastSession.step = "inquiry_type";
  ok(
    sessionStore.shouldThrottle(fastFrom, "تمويل شخصي") === false,
    "اختيار القائمة بالعنوان لا يُحظر خلال ثانية"
  );
  fastSession.step = "salary";
  ok(
    sessionStore.shouldThrottle(fastFrom, "8500") === false,
    "الراتب بعد الاختيار مباشرة لا يُحظر"
  );
  ok(
    sessionStore.shouldThrottle(fastFrom, "8500") === true,
    "تكرار نفس الراتب في نفس الخطوة يُحظر"
  );
  fastSession.step = "commitments";
  ok(
    sessionStore.shouldThrottle(fastFrom, "8500") === false,
    "نفس الرقم في خطوة جديدة لا يُحظر"
  );
  sessionStore.clearSession(fastFrom);

  const salamOnlyFrom = "966501110005@c.us";
  sessionStore.clearSession(salamOnlyFrom);
  const salamOnly = mockMsg(salamOnlyFrom, "سلام");
  const salamOnlyHandled = await handleIncomingMessage(salamOnly.msg);
  ok(salamOnlyHandled === true, "سلام وحدها تفتح القائمة لعميل جديد");
  ok(salamOnly.sent.menus.length >= 1, "تُرسل القائمة بعد سلام");
  sessionStore.clearSession(salamOnlyFrom);

  const aloFrom = "966501110008@c.us";
  sessionStore.clearSession(aloFrom);
  const alo = mockMsg(aloFrom, "الوووووو");
  const aloHandled = await handleIncomingMessage(alo.msg);
  ok(aloHandled === true, "الوووووو تفتح القائمة لعميل جديد");
  ok(alo.sent.menus.length >= 1, "تُرسل القائمة بعد الوووووو");
  ok(sessionStore.getSession(aloFrom), "تُفتح جلسة بعد الوووووو");
  sessionStore.clearSession(aloFrom);

  const aloMidFrom = "966501110009@c.us";
  sessionStore.clearSession(aloMidFrom);
  sessionStore.startSession(aloMidFrom);
  const aloMidSession = sessionStore.getSession(aloMidFrom);
  aloMidSession.step = "salary";
  aloMidSession.jobCategory = "civilian";
  const aloMid = mockMsg(aloMidFrom, "الو");
  const aloMidHandled = await handleIncomingMessage(aloMid.msg);
  ok(aloMidHandled === true, "الو أثناء سؤال الراتب لا يُتجاهل");
  ok(
    sessionStore.getSession(aloMidFrom)?.step === "salary",
    "الو وسط الحسبة لا يعيد القائمة الرئيسية"
  );
  sessionStore.clearSession(aloMidFrom);

  const droppedFrom = "966501110006@c.us";
  sessionStore.clearSession(droppedFrom);
  const dropped = mockMsg(droppedFrom, "نعم");
  ok(
    (await handleIncomingMessage(dropped.msg)) === false,
    "نعم بلا جلسة لا تفتح رداً"
  );
  ok(
    !dropped.sent.texts.some((t) => String(t).includes("انقطعت الحسبة")),
    "لا تُرسل رسالة انقطعت الحسبة"
  );
  const yearsDropped = mockMsg(droppedFrom, "3 سنوات");
  ok(
    (await handleIncomingMessage(yearsDropped.msg)) === false,
    "اختيار السنوات بلا جلسة لا يرسل انقطعت الحسبة"
  );
  ok(
    yearsDropped.sent.texts.length === 0,
    "لا يوجد نص بعد السنوات بلا جلسة"
  );
  const whatHappened = mockMsg(droppedFrom, "الله يكتب الي فيه الخير");
  ok(
    (await handleIncomingMessage(whatHappened.msg)) === false,
    "الكلام العادي بلا جلسة لا يفتح رسالة الانقطاع"
  );
  ok(whatHappened.sent.texts.length === 0, "لا رد على الكلام العادي");

  const restart = mockMsg(droppedFrom, "1");
  ok((await handleIncomingMessage(restart.msg)) === true, "رقم 1 يفتح القائمة بعد الانقطاع");
  ok(restart.sent.menus.length >= 1, "تُرسل القائمة بعد رقم 1");
  sessionStore.clearSession(droppedFrom);

  const flowFrom = "966501110007@c.us";
  sessionStore.clearSession(flowFrom);
  const hello = mockMsg(flowFrom, "مرحبا");
  ok((await handleIncomingMessage(hello.msg)) === true, "مرحبا يفتح القائمة قبل اختيار 1");
  const pickOne = mockMsg(flowFrom, "1");
  ok((await handleIncomingMessage(pickOne.msg)) === true, "رقم 1 بعد مرحبا يكمل المحادثة");
  ok(
    pickOne.sent.menus.some((menu) => String(menu.body || "").includes("أي قطاع")),
    "بعد رقم 1 يُسأل العميل عن القطاع ولا يسكت البوت"
  );
  ok(
    sessionStore.getSession(flowFrom)?.step === "job_type",
    "رقم 1 بعد التحية ينقل الجلسة لسؤال القطاع"
  );
  sessionStore.clearSession(flowFrom);

  const { enqueueTurn } = require("../lib/inbound-turn-queue");
  const turnOrder = [];
  let releaseFirst;
  const gate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const firstTurn = enqueueTurn(
    "966500000111",
    { body: "مرحبا", messageId: "m1" },
    async () => {
      turnOrder.push("start");
      await gate;
      turnOrder.push("start-done");
    }
  );
  const dupTurn = enqueueTurn(
    "966500000111",
    { body: "مرحبا", messageId: "m2" },
    async () => {
      turnOrder.push("dup");
    }
  );
  const nextTurn = enqueueTurn(
    "966500000111",
    { body: "1", messageId: "m3" },
    async () => {
      turnOrder.push("one");
    }
  );
  ok(turnOrder[0] === "start", "رد التحية يبدأ قبل ما يكتمل الإرسال");
  const dupResult = await dupTurn;
  ok(
    dupResult && dupResult.skipped === "duplicate_inflight",
    "تكرار نفس النص أثناء الرد لا يُعالج مرتين"
  );
  releaseFirst();
  await firstTurn;
  await nextTurn;
  ok(
    turnOrder.join(",") === "start,start-done,one",
    "اختيار العميل يُعالج بعد اكتمال رد التحية وبالترتيب"
  );

  console.log("smoke-greeting-trigger: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

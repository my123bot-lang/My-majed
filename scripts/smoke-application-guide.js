/**
 * اختبار: بعد رابط التقديم يُرسل فيديو خطوات التقديم،
 * وحمولة Interakt/Meta تحمل رابط الفيديو العام.
 */
const assert = require("assert");
const fs = require("fs");
const sessionStore = require("../lib/session");
const { handleIncomingMessage } = require("../lib/handlers");
const {
  getApplicationGuide,
  guideFilePath,
  guidePublicUrl,
  CAPTION,
  FILE_NAME,
} = require("../lib/application-guide");
const { sendWhatsAppMediaViaInterakt } = require("../lib/interakt-client");
const { createInteraktMessage } = require("../lib/interakt-adapter");
const { createMetaMessage } = require("../lib/meta-adapter");

function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log("✓", msg);
}

function mockMsg(from, body) {
  const sent = { menus: [], texts: [], media: [] };
  const msg = {
    from,
    body,
    type: "chat",
    sendInteractive: async (menu) => {
      sent.menus.push(menu);
      return { ok: true };
    },
    sendMedia: async (media) => {
      sent.media.push(media);
      return { ok: true };
    },
    reply: async (text) => {
      sent.texts.push(text);
    },
  };
  return { msg, sent };
}

(async () => {
  ok(fs.existsSync(guideFilePath()), "ملف فيديو خطوات التقديم موجود");
  const guide = getApplicationGuide();
  ok(guide && guide.fileName === FILE_NAME, "بيانات دليل التقديم جاهزة");
  ok(guide.kind === "video", "الدليل يُرسل كفيديو حتى يتحرك في واتساب");
  ok(guide.caption === CAPTION, "تعليق الفيديو: خطوات التقديم الإلكتروني");
  ok(fs.statSync(guide.filePath).size > 1000, "حجم الفيديو صالح للإرسال");
  ok(fs.statSync(guide.filePath).size < 16 * 1024 * 1024, "حجم الفيديو ضمن حد واتساب");

  const previousPublic = process.env.PUBLIC_BASE_URL;
  const previousRender = process.env.RENDER_EXTERNAL_URL;
  process.env.PUBLIC_BASE_URL = "https://my-majed.onrender.com/";
  delete process.env.RENDER_EXTERNAL_URL;
  ok(
    guidePublicUrl() ===
      "https://my-majed.onrender.com/media/electronic-application-steps.mp4",
    "الرابط العام يُبنى من PUBLIC_BASE_URL"
  );

  const from = "966509990001@c.us";
  sessionStore.clearSession(from);
  sessionStore.startSession(from);
  const session = sessionStore.getSession(from);
  session.step = "application_method";
  session.jobCategory = "civilian";
  session.salary = 12000;
  const sales = mockMsg(from, "موظف المبيعات");
  ok(
    (await handleIncomingMessage(sales.msg)) === true,
    "اختيار التقديم عن طريق موظف المبيعات يُعالَج"
  );
  ok(
    sales.sent.texts.some(
      (t) =>
        String(t).includes("سيتم الرد عليك من خلال موظف المبيعات في أقرب وقت ممكن") &&
        String(t).includes("ملاحظة/فترة الدوام الرسمية من 9 ص إلى 5 م من الأحد إلى الخميس")
    ),
    "بعد اختيار موظف المبيعات يُرد بأن الموظف سيتواصل قريباً مع ملاحظة الدوام"
  );
  ok(
    !sales.sent.texts.some((t) => String(t).includes("رابط التقديم")),
    "اختيار موظف المبيعات لا يرسل رابط التقديم"
  );
  ok(sales.sent.media.length === 0, "اختيار موظف المبيعات لا يرسل فيديو الخطوات");
  sessionStore.clearSession(from);

  sessionStore.startSession(from);
  const branchSession = sessionStore.getSession(from);
  branchSession.step = "application_method";
  const branch = mockMsg(from, "زيارة الفرع");
  ok(
    (await handleIncomingMessage(branch.msg)) === true,
    "اختيار زيارة الفرع يُعالَج"
  );
  ok(
    branch.sent.texts.some((t) => String(t).includes("معرض السديري")),
    "زيارة الفرع تُرد كما في السابق بموقع الفرع"
  );
  ok(branch.sent.media.length === 0, "زيارة الفرع لا ترسل فيديو التقديم الإلكتروني");
  sessionStore.clearSession(from);

  sessionStore.startSession(from);
  const debt = sessionStore.getSession(from);
  debt.flow = "debt_purchase";
  debt.step = "debt_continue";
  debt.jobCategory = "civilian";
  const debtYes = mockMsg(from, "نعم");
  ok(
    (await handleIncomingMessage(debtYes.msg)) === true,
    "الموافقة على شراء المديونية تُعالَج"
  );
  ok(
    debtYes.sent.menus.some((menu) =>
      String(menu.body || "").includes("موظف المبيعات")
    ),
    "بعد الموافقة على شراء المديونية يُسأل عن موظف المبيعات أو زيارة الفرع"
  );
  ok(
    !debtYes.sent.texts.some((t) => String(t).includes("رابط التقديم")),
    "الموافقة على شراء المديونية لا ترسل رابط التقديم قبل اختيار الطريقة"
  );
  ok(
    sessionStore.getSession(from)?.step === "application_method",
    "جلسة شراء المديونية تنتقل لسؤال طريقة التقديم"
  );

  const debtSales = mockMsg(from, "موظف المبيعات");
  ok(
    (await handleIncomingMessage(debtSales.msg)) === true,
    "اختيار موظف المبيعات لشراء المديونية يُعالَج"
  );
  ok(
    debtSales.sent.texts.some(
      (t) =>
        String(t).includes("سيتم الرد عليك من خلال موظف المبيعات في أقرب وقت ممكن") &&
        String(t).includes("ملاحظة/فترة الدوام الرسمية من 9 ص إلى 5 م من الأحد إلى الخميس")
    ),
    "شراء المديونية عبر موظف المبيعات يُرد بأن الموظف سيتواصل قريباً مع ملاحظة الدوام"
  );
  ok(
    !debtSales.sent.texts.some((t) => String(t).includes("رابط التقديم")),
    "موظف المبيعات في شراء المديونية لا يرسل رابط التقديم"
  );
  ok(
    debtSales.sent.media.length === 0,
    "موظف المبيعات في شراء المديونية لا يرسل فيديو الخطوات"
  );
  sessionStore.clearSession(from);

  sessionStore.startSession(from);
  const debtBranchSession = sessionStore.getSession(from);
  debtBranchSession.flow = "debt_purchase";
  debtBranchSession.step = "application_method";
  const debtBranch = mockMsg(from, "زيارة الفرع");
  ok(
    (await handleIncomingMessage(debtBranch.msg)) === true,
    "اختيار زيارة الفرع لشراء المديونية يُعالَج"
  );
  ok(
    debtBranch.sent.texts.some((t) => String(t).includes("معرض السديري")),
    "زيارة الفرع في شراء المديونية تُرد بموقع الفرع"
  );
  ok(
    debtBranch.sent.media.length === 0,
    "زيارة الفرع في شراء المديونية لا ترسل فيديو التقديم الإلكتروني"
  );
  sessionStore.clearSession(from);

  const previousKey = process.env.INTERAKT_API_KEY;
  const previousFetch = global.fetch;
  const previousMode = process.env.INTERAKT_SEND_MODE;
  process.env.INTERAKT_API_KEY = "test-key";
  process.env.INTERAKT_SEND_MODE = "text";
  const calls = [];
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url: String(url), body });
    if (String(url).includes("/track/users/")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ result: true }),
      };
    }
    if (body.type === "Video" && body.data?.mediaUrl) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            result: true,
            message: "Message created successfully",
            id: "vid",
          }),
      };
    }
    return {
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ result: false, message: "bad media payload" }),
    };
  };

  try {
    const sent = await sendWhatsAppMediaViaInterakt("966501234567", {
      ...guide,
      publicUrl: guidePublicUrl(),
    });
    ok(sent && sent.ok, "Interakt يقبل إرسال فيديو الدليل");
    const videoCall = calls.find((c) => c.body.type === "Video");
    ok(Boolean(videoCall), "طلب Interakt من نوع Video");
    ok(
      videoCall.body.data.mediaUrl ===
        "https://my-majed.onrender.com/media/electronic-application-steps.mp4",
      "Interakt يستلم رابط الفيديو العام"
    );
    ok(
      videoCall.body.data.message === CAPTION,
      "تعليق الفيديو يصل مع رسالة Interakt"
    );

    const interaktMsg = createInteraktMessage({
      phone: "966501234567",
      body: "إلكتروني",
      messageId: "interakt-guide",
    });
    ok(
      typeof interaktMsg.sendMedia === "function",
      "مسار Interakt فيه sendMedia لإرسال الفيديو"
    );

    process.env.META_WA_TOKEN = "meta-token";
    process.env.META_WA_PHONE_NUMBER_ID = "123456";
    const metaCalls = [];
    global.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      metaCalls.push(body);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ messages: [{ id: "wamid.video" }] }),
      };
    };
    const metaMsg = createMetaMessage({
      phone: "966501234567",
      body: "إلكتروني",
      messageId: "wamid.guide",
    });
    await metaMsg.sendMedia({
      ...guide,
      publicUrl: guidePublicUrl(),
    });
    ok(metaCalls[0]?.type === "video", "مسار Meta يرسل type=video");
    ok(
      metaCalls[0]?.video?.link ===
        "https://my-majed.onrender.com/media/electronic-application-steps.mp4",
      "Meta يستلم رابط الفيديو العام"
    );
  } finally {
    global.fetch = previousFetch;
    if (previousKey == null) delete process.env.INTERAKT_API_KEY;
    else process.env.INTERAKT_API_KEY = previousKey;
    if (previousMode == null) delete process.env.INTERAKT_SEND_MODE;
    else process.env.INTERAKT_SEND_MODE = previousMode;
    if (previousPublic == null) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = previousPublic;
    if (previousRender == null) delete process.env.RENDER_EXTERNAL_URL;
    else process.env.RENDER_EXTERNAL_URL = previousRender;
    delete process.env.META_WA_TOKEN;
    delete process.env.META_WA_PHONE_NUMBER_ID;
  }

  console.log("smoke-application-guide: OK");
})().catch((err) => {
  console.error("smoke-application-guide FAILED:", err);
  process.exit(1);
});

/**
 * لوحة تحكم خارجية — مستخدمون، إعدادات، إحصائية.
 * تشغيل: npm run admin
 */
const express = require("express");
const path = require("path");
const os = require("os");
const { exec } = require("child_process");
const CONFIG = require("./config");
const { loadSettingsForAccount, saveSettingsForAccount, listSettingsAccounts } = require("./lib/settings-store");
const { getDashboardStats } = require("./lib/call-stats");
const {
  getLeads,
  deleteLeadById,
  queueElectronicFollowUp,
  setLeadOrderNumber,
  setLeadStatusNote,
  setLeadManualMark,
  setLeadOutcome,
  setLeadWorkplace,
  setLeadArchived,
  exportLeadsBackup,
  writeLeadsBackupCopy,
  importLeadsBackup,
  getFollowUpSafeSettings,
  resolveWaAccountForOpenChat,
} = require("./lib/customer-leads");
const { openWhatsAppChat } = require("./lib/open-wa-chat");
const adminAuth = require("./lib/admin-auth");
const portalAccess = require("./lib/portal-access");
const waAccounts = require("./lib/whatsapp-accounts-store");
const botStatus = require("./lib/bot-status");
const { guideFilePath, FILE_NAME: APPLICATION_GUIDE_FILE } = require("./lib/application-guide");
const { collectShareableLanIps } = require("./lib/lan-host");
const {
  setPausedByPhone,
  isPausedByPhone,
} = require("./lib/owner-chat-control");

const PORT = Number(process.env.PORT || process.env.ADMIN_PORT) || 3000;
const HOST = process.env.ADMIN_HOST || "0.0.0.0";
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || "").trim();

adminAuth.bootstrapFromEnv();

const app = express();
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf ? buf.toString("utf8") : "";
    },
  })
);

// API اختياري لمعادلات التمويل + Webhooks (Interakt / Meta)
app.use("/api/calc", require("./routes/calc"));

app.use("/webhooks/meta", require("./routes/meta-webhook"));
app.use("/webhooks/interakt", require("./routes/interakt-webhook"));

function extractToken(req) {
  const auth = String(req.headers.authorization || "");
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return String(req.headers["x-admin-token"] || "").trim();
}

function resolveUser(req) {
  if (adminAuth.isAdminOpen()) return adminAuth.openAdminUser();

  const token = extractToken(req);
  const portalUser = portalAccess.getPortalSessionUser(token);
  if (portalUser) return portalUser;

  const sessionUser = adminAuth.getSessionUser(token);
  if (sessionUser) return sessionUser;

  const legacyPass =
    String(req.headers["x-admin-password"] || "").trim() ||
    (req.body && typeof req.body.password === "string" ? req.body.password.trim() : "");

  if (ADMIN_PASSWORD && legacyPass === ADMIN_PASSWORD) {
    return adminAuth.legacyAdminUser();
  }

  return null;
}

function requireAuth(req, res, next) {
  if (adminAuth.isAdminOpen()) {
    req.user = adminAuth.openAdminUser();
    return next();
  }
  if (!adminAuth.hasUsers()) return next();

  const user = resolveUser(req);
  if (!user) {
    return res.status(401).json({ ok: false, error: "يلزم تسجيل الدخول" });
  }
  req.user = user;
  return next();
}

function userHasPerm(user, perm) {
  if (user?.portalScope) {
    return portalAccess.hasPortalPermission(user, perm);
  }
  return adminAuth.hasPermission(user, perm);
}

function requirePerm(perm) {
  return (req, res, next) => {
    if (adminAuth.isAdminOpen()) {
      req.user = adminAuth.openAdminUser();
      return next();
    }
    if (!adminAuth.hasUsers()) return next();
    const user = req.user || resolveUser(req);
    if (!user) {
      return res.status(401).json({ ok: false, error: "يلزم تسجيل الدخول" });
    }
    req.user = user;
    if (!userHasPerm(user, perm)) {
      return res.status(403).json({ ok: false, error: "ليس لديك صلاحية لهذا الإجراء" });
    }
    return next();
  };
}

function attachUser(req, _res, next) {
  req.user = resolveUser(req);
  next();
}

app.get("/api/health", (_req, res) => {
  let ownerControl = null;
  try {
    ownerControl = require("./lib/owner-remote-control").describeOwnerControl();
  } catch (_) {
    ownerControl = { enabled: false };
  }
  let metaWebhook = null;
  try {
    metaWebhook = require("./lib/meta-webhook").describeMetaWebhook();
  } catch (_) {
    metaWebhook = { sendConfigured: false };
  }
  let serviceHold = { suspended: false, reason: null };
  try {
    const autoReplyControl = require("./lib/auto-reply-control");
    serviceHold = {
      suspended: autoReplyControl.isServiceHeld(),
      reason: autoReplyControl.isServiceHeld()
        ? autoReplyControl.holdReason()
        : null,
      autoReply: autoReplyControl.statusLabel(),
    };
  } catch (_) {}
  res.json({
    ok: true,
    service: "whatsapp-bot-admin",
    gitCommit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || null,
    gitBranch: process.env.RENDER_GIT_BRANCH || process.env.GIT_BRANCH || null,
    menuStartOnly: true,
    deployedAt: new Date().toISOString(),
    serviceHold,
    ownerControl,
    metaWebhook,
    humanTakeoverOnReply: String(process.env.HUMAN_TAKEOVER_ON_REPLY || "1"),
  });
});

app.get("/api/auth/status", attachUser, (req, res) => {
  const openAccess = adminAuth.isAdminOpen();
  res.json({
    hasUsers: adminAuth.hasUsers(),
    legacyPassword: Boolean(ADMIN_PASSWORD),
    openAccess,
    user: req.user || (openAccess ? adminAuth.openAdminUser() : null),
    roleLabels: adminAuth.ROLE_LABELS,
    roles: adminAuth.ROLES,
  });
});

app.post("/api/auth/setup", (req, res) => {
  try {
    if (adminAuth.hasUsers()) {
      return res.status(400).json({ ok: false, error: "تم الإعداد مسبقاً" });
    }
    const { username, password, displayName } = req.body || {};
    const user = adminAuth.setupFirstAdmin({ username, password, displayName });
    const loginResult = adminAuth.login(user.username, req.body.password);
    res.json({
      ok: true,
      user,
      token: loginResult.ok ? loginResult.token : null,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};

  if (adminAuth.hasUsers()) {
    const result = adminAuth.login(username, password);
    if (!result.ok) {
      return res.status(401).json(result);
    }
    return res.json(result);
  }

  if (ADMIN_PASSWORD && adminAuth.verifyLegacyPassword(password)) {
    return res.json({
      ok: true,
      token: null,
      legacy: true,
      user: adminAuth.legacyAdminUser(),
    });
  }

  return res.status(401).json({ ok: false, error: "أنشئ أول مستخدم من شاشة الإعداد" });
});

app.post("/api/auth/logout", (req, res) => {
  const token = extractToken(req);
  portalAccess.logoutPortal(token);
  adminAuth.logout(token);
  res.json({ ok: true });
});

app.get("/api/portal/auth", (req, res) => {
  const slug = req.query.slug || req.query.portal;
  const key = req.query.k || req.query.key || req.query.token;
  const portal = portalAccess.findPortal(slug, key);
  if (!portal) {
    return res.status(401).json({ ok: false, error: "رابط غير صالح أو منتهي" });
  }
  const session = portalAccess.createPortalSession(portal);
  res.json({
    ok: true,
    token: session.token,
    user: session.user,
    portal: {
      slug: portal.slug,
      label: portal.label,
      waAccountId: portal.waAccountId,
      fullAccess: Boolean(portal.fullAccess),
    },
  });
});

app.get(
  "/api/portal/links",
  requireAuth,
  requirePerm("users:manage"),
  (req, res) => {
    res.json({ ok: true, links: portalAccess.listPortalsForAdmin(req) });
  }
);

app.get("/p/:slug", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use("/admin/api", require("./routes/admin-api"));

app.get(["/admin", "/admin/"], (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/panel", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/", (req, res) => {
  const slug = req.query.portal || req.query.p;
  const key = req.query.k || req.query.key || req.query.token;
  if (slug && key) {
    return res.redirect(
      `/p/${encodeURIComponent(String(slug).trim().toLowerCase())}?k=${encodeURIComponent(String(key).trim())}`
    );
  }
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/api/auth/me", attachUser, (req, res) => {
  if (!req.user) {
    return res.status(401).json({ ok: false, error: "غير مسجل" });
  }
  res.json({ ok: true, user: req.user });
});

app.get("/api/users", requireAuth, requirePerm("users:manage"), (_req, res) => {
  res.json({ ok: true, users: adminAuth.listUsers(), roleLabels: adminAuth.ROLE_LABELS });
});

app.get("/api/users/:id", requireAuth, requirePerm("users:manage"), (req, res) => {
  try {
    res.json({ ok: true, ...adminAuth.getUserDetail(req.params.id) });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

app.post("/api/users", requireAuth, requirePerm("users:manage"), (req, res) => {
  try {
    const user = adminAuth.createUser(req.body || {});
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.patch("/api/users/:id", requireAuth, requirePerm("users:manage"), (req, res) => {
  try {
    const user = adminAuth.updateUser(req.params.id, req.body || {}, req.user.id);
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete("/api/users/:id", requireAuth, requirePerm("users:manage"), (req, res) => {
  try {
    adminAuth.deleteUser(req.params.id, req.user.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post("/api/users/:id/password", requireAuth, (req, res) => {
  try {
    const { password } = req.body || {};
    const targetId = req.params.id;
    const isSelf = targetId === req.user.id;
    const isAdmin = userHasPerm(req.user, "users:manage");

    if (!isSelf && !isAdmin) {
      return res.status(403).json({ ok: false, error: "غير مصرح" });
    }

    adminAuth.setUserPassword(targetId, password, req.user.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get(
  "/api/settings",
  requireAuth,
  requirePerm("settings:read"),
  portalAccess.enforceWaScope,
  (req, res) => {
    const waAccountId = String(req.query.waAccountId || "majed").trim();
    res.json({
      waAccountId,
      accounts: listSettingsAccounts(),
      ...loadSettingsForAccount(waAccountId),
    });
  }
);

app.post(
  "/api/settings",
  requireAuth,
  requirePerm("settings:write"),
  portalAccess.enforceWaScope,
  (req, res) => {
  try {
    const body = req.body || {};
    const waAccountId = String(
      body.waAccountId || req.query.waAccountId || "majed"
    ).trim();
    const {
      password: _pw,
      ok: _ok,
      waAccountId: _wa,
      accounts: _accounts,
      ...fields
    } = body;
    const saved = saveSettingsForAccount(waAccountId, fields);
    res.json({ ok: true, waAccountId, settings: saved });
  } catch (err) {
    console.error("[settings] فشل الحفظ:", err.message);
    res.status(400).json({ ok: false, error: err.message });
  }
  }
);

app.get("/api/health", (_req, res) => {
  let ownerControl = null;
  try {
    ownerControl = require("./lib/owner-remote-control").describeOwnerControl();
  } catch (_) {
    ownerControl = { enabled: false };
  }
  let metaWebhook = null;
  try {
    metaWebhook = require("./lib/meta-webhook").describeMetaWebhook();
  } catch (_) {
    metaWebhook = { sendConfigured: false };
  }
  let serviceHold = { suspended: false, reason: null };
  try {
    const autoReplyControl = require("./lib/auto-reply-control");
    serviceHold = {
      suspended: autoReplyControl.isServiceHeld(),
      reason: autoReplyControl.isServiceHeld()
        ? autoReplyControl.holdReason()
        : null,
      autoReply: autoReplyControl.statusLabel(),
    };
  } catch (_) {}
  res.json({
    ok: true,
    service: "whatsapp-bot-admin",
    features: { deleteLead: true, menuStartOnly: true },
    gitCommit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || null,
    gitBranch: process.env.RENDER_GIT_BRANCH || process.env.GIT_BRANCH || null,
    serviceHold,
    ownerControl,
    metaWebhook,
  });
});

app.get(
  "/api/stats",
  requireAuth,
  requirePerm("stats:read"),
  portalAccess.enforceWaScope,
  (req, res) => {
    const waAccountId = req.query.waAccountId || null;
    res.json(getDashboardStats({ waAccountId }));
  }
);

app.get(
  "/api/leads",
  requireAuth,
  requirePerm("stats:read"),
  portalAccess.enforceWaScope,
  (req, res) => {
  try {
    const {
      status,
      limit,
      page,
      offset,
      waAccountId,
      applicationMethod,
      phoneSearch,
      orderNumberSearch,
      manualMark,
      day,
      q,
      search,
      followupFilter,
      phonesOnly,
    } = req.query || {};
    const payload = getLeads({
      status,
      limit,
      page,
      offset,
      waAccountId,
      applicationMethod,
      phoneSearch,
      orderNumberSearch,
      manualMark,
      day,
      q: q || search,
      followupFilter,
      phonesOnly: phonesOnly === "1" || phonesOnly === "true",
    });
    if (Array.isArray(payload?.leads)) {
      payload.leads = payload.leads.map((row) => ({
        ...row,
        autoReplyPaused: isPausedByPhone(
          row.phone,
          row.waAccountId || waAccountId || null
        ),
      }));
    }
    res.json(payload);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || "خطأ في سجل العملاء" });
  }
  }
);

app.post(
  "/api/leads/open-chat",
  requireAuth,
  requirePerm("stats:read"),
  portalAccess.enforceWaScope,
  async (req, res) => {
  try {
    const phone = req.body?.phone;
    if (!phone) {
      return res.status(400).json({
        ok: false,
        error: "رقم العميل مطلوب",
      });
    }
    const { waAccountId } = resolveWaAccountForOpenChat(phone, {
      waAccountId: req.body?.waAccountId,
      waAccountLabel: req.body?.waAccountLabel,
    });
    if (!waAccountId) {
      return res.status(400).json({
        ok: false,
        error:
          "لم يُحدد جوال البوت — اختر حساب ماجد، أو سجّل العميل من نافذة البوت",
      });
    }
    // أخذ المحادثة: أوقف الرد الآلي لهذا العميل أولاً (حتى لو فشل فتح المتصفح على السحابة)
    let autoReplyPaused = false;
    try {
      const pauseResult = setPausedByPhone(phone, true, { waAccountId });
      autoReplyPaused = Boolean(pauseResult?.ok && pauseResult?.paused);
    } catch (pauseErr) {
      console.warn("[open-chat] تعذّر إيقاف الرد الآلي:", pauseErr.message);
    }

    try {
      const result = await openWhatsAppChat(waAccountId, phone);
      res.json({
        ...result,
        autoReplyPaused,
        message: autoReplyPaused
          ? "تم فتح المحادثة وإيقاف الرد الآلي لهذا العميل. اضغط «تشغيل الرد الآلي» في سجل العملاء للاستئناف."
          : result?.message || "تم فتح المحادثة",
      });
    } catch (openErr) {
      if (autoReplyPaused) {
        return res.json({
          ok: true,
          opened: false,
          autoReplyPaused: true,
          phone,
          waAccountId,
          message:
            "تم إيقاف الرد الآلي لهذا العميل. على السحابة افتح المحادثة من واتساب يدوياً — كتابة Stop من تطبيق الأعمال لا تصل للخادم.",
        });
      }
      throw openErr;
    }
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || "تعذّر فتح المحادثة" });
  }
  }
);

/**
 * إيقاف / استئناف الرد الآلي لعميل واحد (بديل لأمر stop/start في المحادثة)
 * body: { phone, paused: true|false, waAccountId? }
 */
app.post(
  "/api/leads/auto-reply",
  requireAuth,
  requirePerm("stats:read"),
  portalAccess.enforceWaScope,
  (req, res) => {
    try {
      const phone = req.body?.phone;
      if (!phone) {
        return res.status(400).json({ ok: false, error: "رقم العميل مطلوب" });
      }
      const paused = Boolean(req.body?.paused);
      const { waAccountId } = resolveWaAccountForOpenChat(phone, {
        waAccountId: req.body?.waAccountId,
        waAccountLabel: req.body?.waAccountLabel,
      });
      const result = setPausedByPhone(phone, paused, {
        waAccountId: waAccountId || req.body?.waAccountId || undefined,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      res.json({
        ...result,
        message: paused
          ? "تم إيقاف الرد الآلي لهذا العميل"
          : "تم استئناف الرد الآلي لهذا العميل",
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message || "خطأ" });
    }
  }
);

app.get(
  "/api/leads/auto-reply",
  requireAuth,
  requirePerm("stats:read"),
  portalAccess.enforceWaScope,
  (req, res) => {
    try {
      const phone = req.query?.phone;
      if (!phone) {
        return res.status(400).json({ ok: false, error: "رقم العميل مطلوب" });
      }
      const waAccountId = String(req.query?.waAccountId || "").trim() || null;
      const paused = isPausedByPhone(phone, waAccountId);
      res.json({ ok: true, phone, waAccountId, paused });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message || "خطأ" });
    }
  }
);

app.patch(
  "/api/leads/:id/order-number",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadOrderNumber(req.params.id, req.body?.orderNumber);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.patch(
  "/api/leads/:id/status-note",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadStatusNote(req.params.id, req.body?.note);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.patch(
  "/api/leads/:id/manual-mark",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadManualMark(req.params.id, req.body?.mark);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.patch(
  "/api/leads/:id/outcome",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadOutcome(req.params.id, req.body?.outcome);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.patch(
  "/api/leads/:id/workplace",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadWorkplace(req.params.id, req.body?.workplace);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.post(
  "/api/leads/:id/archive",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadArchived(req.params.id, req.body?.archived !== false);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.post(
  "/api/leads/:id/unarchive",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      const lead = setLeadArchived(req.params.id, false);
      res.json({ ok: true, lead });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.get(
  "/api/leads/export",
  requireAuth,
  requirePerm("stats:read"),
  (_req, res) => {
    try {
      const backup = exportLeadsBackup();
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="customers-backup-${new Date().toISOString().slice(0, 10)}.json"`
      );
      res.send(JSON.stringify(backup, null, 2));
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  }
);

app.post(
  "/api/leads/backup",
  requireAuth,
  requirePerm("settings:write"),
  (_req, res) => {
    try {
      res.json(writeLeadsBackupCopy());
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  }
);

app.post(
  "/api/leads/import",
  requireAuth,
  requirePerm("settings:write"),
  (req, res) => {
    try {
      res.json(importLeadsBackup(req.body || {}));
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.get("/api/leads/followup-template", requireAuth, requirePerm("settings:read"), (_req, res) => {
  const safe = getFollowUpSafeSettings();
  res.json({
    ok: true,
    message: CONFIG.followUp?.electronicMessage || "",
    outboundSafe: safe,
  });
});

function deleteLeadHandler(req, res) {
  try {
    const result = deleteLeadById(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
}

app.delete(
  "/api/leads/:id",
  requireAuth,
  requirePerm("settings:write"),
  deleteLeadHandler
);

app.post(
  "/api/leads/:id/delete",
  requireAuth,
  requirePerm("settings:write"),
  deleteLeadHandler
);

app.post(
  "/api/leads/send-followup",
  requireAuth,
  requirePerm("settings:write"),
  portalAccess.enforceWaScope,
  (req, res) => {
  try {
    const body = req.body || {};
    const message = String(body.message || "").trim();
    const waAccountId = body.waAccountId ? String(body.waAccountId).trim() : "";
    const leadId = body.leadId ? String(body.leadId).trim() : "";
    const onlyUnsent = body.onlyUnsent !== false;
    const dryRun = Boolean(body.dryRun);

    if (!message) {
      return res.status(400).json({ ok: false, error: "نص الرسالة مطلوب" });
    }

    const result = queueElectronicFollowUp({
      message,
      waAccountId: waAccountId || undefined,
      leadId: leadId || undefined,
      onlyUnsent,
      dryRun,
      delayMs: body.delayMs,
      limit: body.limit,
      skipIfFollowedUpWithinHours: body.skipIfFollowedUpWithinHours,
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || "تعذّر إضافة الرسائل للطابور" });
  }
  }
);

app.get("/api/whatsapp/accounts", requireAuth, requirePerm("whatsapp:manage"), (_req, res) => {
  res.json({ ok: true, ...waAccounts.listAccounts() });
});

app.get("/api/whatsapp/status", requireAuth, requirePerm("whatsapp:manage"), (_req, res) => {
  res.json({ ok: true, ...botStatus.getStatusForDashboard(), ...waAccounts.listAccounts() });
});

app.post("/api/whatsapp/accounts", requireAuth, requirePerm("whatsapp:manage"), (req, res) => {
  try {
    const account = waAccounts.addAccount(req.body || {});
    res.json({ ok: true, account, needsBotRestart: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post(
  "/api/whatsapp/accounts/:id/activate",
  requireAuth,
  requirePerm("whatsapp:manage"),
  (req, res) => {
    try {
      const account = waAccounts.setActiveAccount(req.params.id);
      botStatus.writeStatusForAccount(account.id, {
        label: account.label,
        status: "pending_restart",
        qr: null,
        phone: null,
      });
      res.json({
        ok: true,
        account,
        needsBotRestart: true,
        message:
          `تم تفعيل ${account.label}. شغّل: start-bot.bat أو start-majed.bat`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

app.delete(
  "/api/whatsapp/accounts/:id",
  requireAuth,
  requirePerm("whatsapp:manage"),
  (req, res) => {
    try {
      waAccounts.deleteAccount(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  }
);

/** توافق قديم */
app.get("/api/auth-required", (_req, res) => {
  res.json({ required: adminAuth.hasUsers() || Boolean(ADMIN_PASSWORD) });
});

app.get(`/media/${APPLICATION_GUIDE_FILE}`, (_req, res) => {
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(guideFilePath());
});

app.use((req, res, next) => {
  if (/\.(html|js|css)$/i.test(req.path)) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  }
  next();
});
app.use(express.static(path.join(__dirname, "public")));

function getLanAddresses() {
  return collectShareableLanIps();
}

const LOCAL_URL = `http://127.0.0.1:${PORT}`;

function openBrowser(url) {
  if (process.env.ADMIN_NO_OPEN === "1") return;

  let cmd;
  if (process.platform === "win32") {
    cmd = `start "" "${url}"`;
  } else if (process.platform === "darwin") {
    cmd = `open "${url}"`;
  } else {
    cmd = `xdg-open "${url}"`;
  }

  exec(cmd, (err) => {
    if (err) {
      console.log("  افتح المتصفح يدوياً:", url);
    }
  });
}

function printStartupBanner() {
  const ips = getLanAddresses();
  console.log("============================================");
  console.log("  لوحة تحكم بوت واتساب");
  console.log("============================================");
  console.log(`  محلي:    ${LOCAL_URL}`);
  if (ips.length) {
    ips.forEach((ip) => console.log(`  شبكة:    http://${ip}:${PORT}`));
  }
  if (adminAuth.isAdminOpen()) {
    console.log("  الدخول:  مفتوح بدون كلمة مرور (ADMIN_OPEN=1)");
  } else if (adminAuth.hasUsers()) {
    console.log("  الدخول:  مستخدمون في data/admin-users.json");
  } else if (ADMIN_PASSWORD) {
    console.log("  الدخول:  ADMIN_PASSWORD (أو أنشئ مستخدمين من اللوحة)");
  } else {
    console.log("  الدخول:  إعداد أول مستخدم من اللوحة");
  }
  console.log("  (لإيقاف اللوحة: Ctrl+C في هذه النافذة)");
  console.log("  روابط البوابة (للموظفين):");
  try {
    for (const row of portalAccess.listPortalUrlsForConsole()) {
      console.log(`    ${row.label}:`);
      console.log(`      محلي:   ${row.localUrl}`);
      console.log(`      شبكة:   ${row.networkUrl}`);
    }
  } catch (err) {
    console.warn("  تعذر قراءة روابط البوابة:", err.message);
  }
  console.log("============================================\n");
}

function startServer({ openAdminBrowser = true } = {}) {
  const server = app.listen(PORT, HOST, () => {
    printStartupBanner();
    if (openAdminBrowser && process.env.CLOUD !== "1") {
      setTimeout(() => openBrowser(LOCAL_URL), 400);
    }
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error("============================================");
      console.error(`  المنفذ ${PORT} مستخدم مسبقاً`);
      console.error("============================================");
      console.error("  اللوحة قد تكون شغّالة بالفعل. جرّب فتح:");
      console.error(`  ${LOCAL_URL}`);
      console.error("");
      console.error("  لإيقاف النسخة القديمة (PowerShell كمسؤول):");
      console.error(`  netstat -ano | findstr :${PORT}`);
      console.error("  taskkill /PID <رقم_العملية> /F");
      console.error("");
      console.error("  أو شغّل على منفذ آخر:");
      console.error("  set ADMIN_PORT=3001 && npm run admin");
      console.error("============================================\n");
      if (openAdminBrowser && process.env.CLOUD !== "1") {
        openBrowser(LOCAL_URL);
      }
      process.exit(1);
    }
    throw err;
  });

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer, PORT, HOST };

/**
 * =============================================================================
 * CONFIG — المصدر الوحيد لتعديل الرسائل / الشروط / الحسبات / الأرقام
 * =============================================================================
 * عدّل هذا الملف فقط لتغيير سلوك العرض (النصوص والأرقام والحدود).
 * منطق الخطوات والتدفقات يبقى في lib/handlers.js دون تغيير ترتيب الأسئلة.
 *
 * ملاحظات مستقبلية (مذكورة للتوسع):
 * - يمكن نقل sessions إلى Redis/DB عند التشغيل على VPS متعدد العمليات.
 * - يمكن ربط contact.phone بمتغير بيئة process.env.CONTACT_PHONE
 * =============================================================================
 */

function visibleContactPhones(phone1, phone2) {
  const phones = [];
  for (const phone of [phone1, phone2]) {
    const value = String(phone || "").trim();
    if (value && !phones.includes(value)) phones.push(value);
  }
  return phones;
}

module.exports = {
  // ---------------------------------------------------------------------------
  // عام
  // ---------------------------------------------------------------------------
  brand: {
    name: "ماجد",
    contactPhone: "0507009290",
    contactHint: "من طرف ماجد",
    /** عدّل نصوص الخيارات 2 و 4 و 5 من هنا */
    debtPurchaseInfo: `لطلب شراء المديونية فضلاً تواصل معنا على الرقم:
0507009290

وأرسل:
من طرف ماجد — شراء مديونية`,
    workingHours: `ساعات ووقت الدوام الرسمي:

من الأحد إلى الخميس
9:00 صباحاً — 5:00 مساءً`,
    locationInfo: `موقعنا/حائل معرض السديري للسيارات
عند حضورك اسأل عن الموظف ماجد`,
  },

  // ---------------------------------------------------------------------------
  // نوع العمل — التمويل الشخصي الجديد (نسب الفائدة %)
  // شراء المديونية: debtPurchase.interestRate (12% للجميع)
  // المدني الحكومي والمتقاعد 15.5% | القطاع الخاص 16.5% | العسكري 17%
  // ---------------------------------------------------------------------------
  jobCategories: {
    military: { label: "عسكري", interestRate: 17 },
    civilian: { label: "مدني", interestRate: 15.5 },
    retired: { label: "متقاعد", interestRate: 15.5 },
  },

  /** جهة المدني بعد اختيار «مدني» — الحكومي يتبع نسبة المدني أعلاه */
  civilianSectors: {
    government: { label: "حكومي" },
    private: { label: "قطاع خاص", interestRate: 16.5 },
  },

  // ---------------------------------------------------------------------------
  // حدود الشروط (قبول / رفض)
  // ---------------------------------------------------------------------------
  limits: {
    /** احتياط — يُستخدم إن لم يُحدد قطاع العميل */
    minSalary: 4000,
    /** أقل راتب للتمويل الشخصي العادي وشراء المديونية — عسكري 10,000 */
    minSalaryByCategory: {
      military: 10000,
      civilian: 4000,
      retired: 4000,
    },
    /** أقل مبلغ تقديري للقبول في المسار الشخصي */
    minEstimatedAmount: 15000,
    /** حد راتب مسار التمويل العقاري */
    propertyMinSalary: 7000,
    /** حد إيقاف الخدمات/التعثرات (يُسأل عنه نعم/لا وليس رقماً مباشرة) */
    propertyMaxDebtLabel: "350 ألف",
    /** عقاري + شخصي: أقل راتب (عسكري من 7,000 إذا لا يوجد عقاري) */
    comboMinSalary: 7000,
    /** نسبة التزامات من الراتب تُعتبر مرتفعة (مثال 0.25 = 25%) */
    civilianHighCommitmentsRatio: 0.25,
  },

  /**
   * مسار التمويل الشخصي (خيار 1) — مرجع لكل قطاع
   * التنفيذ: lib/handlers.js + lib/calculations.js
   */
  personalFinancingPath: {
    /** خطوات مشتركة بعد اختيار «تمويل شخصي» */
    steps: [
      "job_type",
      "salary",
      "real_estate",
      "commitments",
      "personal_amount_detail",
      "lower_amount_choice",
      "loan_term_pick",
      "application_method",
    ],
    military: {
      minEntrySalary: 7000,
      minPersonalSalary: 10000,
      remoteAllowanceIfGrossFrom: 10000,
      noPropertyBelowPersonalMin: "property_combo_only",
      withPropertyBelowPersonalMin: "reject",
      atOrAbovePersonalMin: "standard",
    },
    civilian: {
      minEntrySalary: 4000,
      flow: "standard",
      comboFallback:
        "no_property + salary >= 7000 + amount < 15000 + commitments >= 25% of salary",
    },
    retired: {
      sameAs: "civilian",
      showsAgeNotice: true,
    },
  },

  /** خيار عقاري + شخصي (عسكري ومدني) — مثال إجمالي مليون */
  comboPackage: {
    totalExample: 1000000,
    propertyAmount: 400000,
    personalAmount: 600000,
    minSalary: 7000,
  },

  /**
   * مسار شراء المديونية (خيار 2) — مرجع لكل قطاع
   * التنفيذ: lib/handlers.js + lib/debt-purchase.js
   */
  debtPurchasePath: {
    steps: [
      "job_type",
      "salary",
      "real_estate",
      "commitments",
      "debt_purchase_amount",
      "debt_continue",
    ],
    interestRatePercent: 12,
    surplusMaxRatioOfDebt: 0.5,
    military: {
      minEntrySalary: 7000,
      belowPersonalMinNoProperty: "property_combo_only",
      belowPersonalMinWithProperty: "reject",
      atOrAbovePersonalMin: "debt_amount_offer",
      remoteAllowanceIfGrossFrom: 10000,
      comboDeclined: "apology_close",
    },
    civilian: {
      minEntrySalary: 4000,
      noPropertyMinSalaryForCombo: 7000,
      comboAtCommitmentsIfNoProperty: true,
      comboDeclined: "continue_debt_amount",
    },
    retired: { sameAs: "civilian" },
  },

  /** مسار شراء المديونية */
  debtPurchase: {
    /** فائدة سنوية على الإجمالي — جميع القطاعات */
    interestRate: 12,
    /** أقصى فائض شخصي = نسبة من مبلغ المديونية (مثال 20000 → فائض حتى 10000) */
    surplusMaxRatioOfDebt: 0.5,
    letterCompanyExample: "إمكان",
  },

  // ---------------------------------------------------------------------------
  // نسب ومعادلة الحسبة (المسار الشخصي — خطوة الالتزامات)
  // income = الراتب الأساسي (+ الدعم الشهري فقط إذا realEstate === supported)
  // amount = (((income * ratio) - commitments) * multiplier) / divisor
  // ---------------------------------------------------------------------------
  calculation: {
    ratios: {
      supported: 0.65,
      unsupported: 0.55,
      none: 0.45,
    },
    multiplier: 60,
    divisor: 1.725,
  },

  /** بعد الحسبة: تقريب المبلغ، الأقساط، التقديم الإلكتروني */
  financing: {
    /**
     * تقريب مبلغ العرض (حساب صحيح بدون كسور):
     * - 27,826 → 27,000 (باقي الآلاف 800–899)
     * - 28,923 → 28,900 | 10,330 → 10,300 (باقي الآلاف غير ذلك → لمئة)
     */
    roundToHundreds: 100,
    roundThousandsRemainderMin: 800,
    roundThousandsRemainderMax: 900,
    /** مبالغ كبيرة جداً: للأسفل لأقرب 10,000 (100,335 → 100,000) */
    roundToTenThousandsMinAmount: 100000,
    roundToTenThousandsStep: 10000,
    /** خطوة خفض المبلغ عند طلب مبلغ أقل (40,000 → 35,000 → …) */
    lowerStep: 5000,
    /** أقل مبلغ في قائمة «مبلغ أقل» — 44,000 تعرض: 40,000 … 10,000 */
    minLowerAmount: 10000,
    /** مدة التمويل الافتراضية بالأشهر (قبل اختيار العميل) */
    loanTermMonths: 60,
    /** خيارات مدة التمويل بالسنوات — تُعرض فقط بعد اختيار مبلغ أقل */
    loanTermYearsOptions: [1, 2, 3, 4, 5],
    /**
     * معادلة القسط (تمويل شخصي جديد — جميع القطاعات):
     * قسط = (المبلغ ÷ 60) + (المبلغ × نسبة الفائدة ÷ 12)
     * أمثلة: 10,000 @ 15.5% → 296 | 150,000 @ 17% → 4,625
     */
    installmentFormula: "equalPrincipal",
    installmentFormulaByCategory: {
      military: "equalPrincipal",
      civilian: "equalPrincipal",
      retired: "equalPrincipal",
    },
    /** قسط التمويل العقاري القديم — يُخصم تلقائياً ولا يُطلب من العميل إدخاله */
    oldMortgageInstallment: 1667,
    portalUrl: "https://portal.sfco.com.sa/?DSA=SF1888",
    employeeName: "ماجد",
    employeePhone: "0507009290",
    /** التمويل الشخصي — تقديم إلكتروني واستفسارات المسار الشخصي */
    personalAgentName: "ماجد",
    personalAgentPhone: "0507009290",
    /** زيارة الفرع — بعد اختيار التقديم بالفرع */
    branchEmployeeName: "ماجد",
    branchEmployeePhone: "0507009290",
    /** باقة عقاري + شخصي — عند قبول العرض والتواصل (مستنفذ بدون عقاري) */
    propertyComboAgentName: "المسؤول العقاري",
    propertyComboAgentPhone: "0566817985",
    propertyComboAgentPhone2: "",
    propertyComboAgentPhones: ["0566817985"],
    propertyComboContactFooter: "من طرف ماجد\nبالتوفيق ربي ييسر أمرك",
    /** أرقام مسار إيقاف الخدمات بعد قبول الباقة */
    serviceStopContactPhones: ["0566817985"],
    /** إيقاف الخدمات — المندوب عند رغبة العميل بالتواصل */
    serviceStopAgentName: "أبو تركي",
    serviceStopAgentPhone: "0566817985",
    serviceStopContactHint: "من طرف ماجد",
  },

  // ---------------------------------------------------------------------------
  // إيقاف مؤقت للبوت كله — يبقى بعد إعادة التشغيل حتى يُرجَع هذا العلم false
  // تجاوز طارئ: BOT_SUSPENDED=0 يشغّل · BOT_SUSPENDED=1 يوقف بغض النظر عن العلم
  // ---------------------------------------------------------------------------
  serviceHold: {
    suspended: false,
    reason: "إيقاف مؤقت إلى إشعار آخر",
  },

  // ---------------------------------------------------------------------------
  // أوامر stop / start — من العميل (وارد) أو من حسابك (صادر fromMe)
  // ---------------------------------------------------------------------------
  botControl: {
    stopCommands: ["stop", "ايقاف", "إيقاف", "توقف"],
    startCommands: ["start", "استئناف", "تشغيل"],
    stopAllCommands: [
      "stop all",
      "stopall",
      "ايقاف الكل",
      "إيقاف الكل",
      "توقف الكل",
    ],
    startAllCommands: [
      "start all",
      "startall",
      "استئناف الكل",
      "تشغيل الكل",
    ],
    chatPausedReply:
      "تم إيقاف الرد الآلي لهذا العميل فقط.\n\nباقي العملاء ما زال الرد الآلي يعمل لهم.",
    chatResumedReply: "تم استئناف الرد الآلي لهذا العميل.",
    /** رد للعميل عند إرسال start */
    customerResumedReply:
      "تم استئناف الرد الآلي على هذه المحادثة.\n\nأرسل مرحبا للمتابعة.",
    pausedReply: "تم إيقاف الرد الآلي على جميع العملاء.",
    resumedReply:
      "تم استئناف الرد الآلي على جميع العملاء.\n\n(شمل المحادثات التي أوقفت بـ stop)",
  },

  // ---------------------------------------------------------------------------
  // إعدادات البوت والجلسات
  // ---------------------------------------------------------------------------
  session: {
    /** تأخير بين رسائل نفس العميل لتقليل السبام والردود المتكررة */
    spamDelayMs: 1200,
    /**
     * كلمات إعادة ضبط الجلسة من أول خطوة (أي خطأ في الإدخال).
     * تُطابق أيضاً إعاده/اعاده بعد توحيد ة→ه وأ/إ→ا.
     */
    resetKeywords: ["reset", "إعادة", "اعادة", "إعاده", "اعاده"],
    /**
     * كلمات إعادة الضبط وسط الجلسة — مرحبا / هلا فقط.
     * لا تُضاف «السلام عليكم» هنا حتى لا تُصفَّر الحسبة إذا حيّا العميل أثناء الأسئلة.
     */
    restartKeywords: ["مرحبا", "هلا"],
    /**
     * كلمات بدء القائمة لعميل جديد أو بعد إغلاق الجلسة.
     * تشمل تحية السلام حتى يرد البوت فوراً على أول رسالة معتادة من العملاء.
     * «1» يفتح القائمة خارج الجلسة النشطة فقط (لا يعيد الضبط وسط الحسبة) ويبقى تطابقاً كاملاً.
     */
    menuStartKeywords: [
      "مرحبا",
      "هلا",
      "أهلا",
      "اهلا",
      "السلام عليكم",
      "سلام عليكم",
      "وعليكم السلام",
      "السلام",
      "سلام",
      "1",
    ],
    /**
     * بعد إرسال الرابط أو إتمام التقديم — لا تُعاد القائمة تلقائياً بعد عدد رسائل؛
     * القائمة تظهر فقط بكلمات menuStartKeywords.
     */
    postCloseMenuThreshold: 9999,
    /**
     * تنظيف ذاكرة lastMessageTime للمستخدمين غير النشطين (بالساعات).
     * لا يغيّر تجربة المستخدم — يمنع تراكم الذاكرة على VPS طويل الأمد.
     */
    rateLimitCleanupHours: 24,
  },

  /** رسالة متابعة التقديم الإلكتروني — تُرسل من لوحة التحكم */
  followUp: {
    electronicMessage: `السلام عليكم
هل قدمت تمويل؟
أرسل رقم الطلب (يبدأ بـ 101).`,
    plusMessage: `السلام عليكم
نأسف لعدم تقديمكم للطلب`,
    skipIfFollowedUpWithinHours: 20,
    dailyLimit: 250,
    minDelayMs: 8000,
    maxBatchSize: 250,
  },

  /** تأخير بين رسائل المتابعة الصادرة من اللوحة (مللي ثانية) */
  outbound: {
    delayMs: 3500,
    pollMs: 2500,
  },

  // ---------------------------------------------------------------------------
  // Puppeteer / WhatsApp Web
  // ---------------------------------------------------------------------------
  puppeteer: {
  /** false = تفتح نافذة Chrome ويظهر QR داخل واتساب ويب | true = مخفي (QR من اللوحة فقط) */
  headless: false,
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,720",
    "--start-maximized",
  ],
},

  // ---------------------------------------------------------------------------
  // الرسائل — كل نص يظهر للعميل
  // ---------------------------------------------------------------------------
  messages: {
    readyLog: "البوت جاهز ويستقبل رسائل واتساب",
    qrLog: "امسح QR من واتساب:",
    nonText:
      "الرد على الأسئلة يكون بالكتابة (اكتب رقم الخيار أو نص الإجابة).",

    start: `وعليكم السلام ورحمه الله وبركاته

مرحبا معك ماجد.
مانوع استفسارك؟

1- تمويل شخصي
2- شراء مديونية
3- عليك إيقاف خدمات وتبي الحل
4- ساعات ووقت الدوام الرسمي
5- موقعنا
6- خدمات مابعد البيع
7- سياسة الرواتب المطلوبة`,

    pauseChatAutoReply: `تم إيقاف الرد الآلي على هذه المحادثة فقط.

لن يصلك رد تلقائي هنا بعد الآن.`,

    invalidInquiryType: `الرجاء الرد على السؤال بالشكل الصحيح.

اكتب رقم الخيار أو نص الإجابة:

1- تمويل شخصي
2- شراء مديونية
3- عليك إيقاف خدمات وتبي الحل
4- ساعات ووقت الدوام الرسمي
5- موقعنا
6- خدمات مابعد البيع
7- سياسة الرواتب المطلوبة`,

    afterSalesEarlyPayoff: `تم اختيار: سداد مبكر

أرسل البيانات التالية:
1- الاسم الثلاثي
2- رقم الهوية
3- رقم الجوال المسجل لدينا`,

    afterSalesCollectionIssue: `تم اختيار: مشكلة بالتحصيل

أرسل:
1- اسمك الثلاثي
2- سجلك المدني
3- اشرح مشكلتك`,

    afterSalesComplaint: `تم اختيار: شكاوى

أرسل:
1- اسمك الثلاثي
2- سجلك المدني`,

    afterSalesDetailsReceived: `تم استلام طلبك، بيتواصل معك الموظف ماجد قريباً.
رقم التواصل: 0507009290`,

    salaryPolicyNote: () => {
      const fmt = (n) => Number(n).toLocaleString("en-US");
      const mins = module.exports.limits.minSalaryByCategory;
      return `أقل راتب ينزل في الصراف إيداع راتب

* ${fmt(mins.civilian)} ريال للمدني
* ${fmt(mins.retired)} ريال للمتقاعد
* ${fmt(mins.military)} ريال للعسكري

ملاحظة: أقل مما ذُكر يتم رفضه.`;
    },

    civilianSectorPrompt: `اختر نوع الجهة:

1- حكومي
2- قطاع خاص`,

    companySearchPrompt: `أرسل اسم الشركة للبحث في قائمة الشركات المعتمدة
أو جزء منها.

مثال:
ارامكس، المراعي، ارامكو، سابك، بنك الاهلي`,

    companyNotFound: `نعتذر منك، الشركة غير موجودة ضمن قائمة الشركات المعتمدة.

أعد كتابة اسم الشركة بشكل أوضح، أو اكتب: مرحبا للعودة للقائمة.`,

    companyApproved: (companyName) =>
      `تم اعتماد الجهة:
${companyName}`,

    inquiryMenuFooter: `

للقائمة الرئيسية اكتب: مرحبا أو هلا أو 1`,

    militaryFinancingUnavailable: `نعتذر منكم التمويل غير متاح في الوقت الحالي للقطاع العسكري`,

    privateFinancingUnavailable: `نعتذر منكم التمويل غير متاح في الوقت الحالي للقطاع الخاص`,

    jobType: `أي قطاع؟

اكتب رقم الخيار أو نص الإجابة:

1- مدني
2- عسكري
3- متقاعد`,

    invalidJobType: `الرجاء الرد على السؤال بالشكل الصحيح.

أي قطاع؟

1- مدني
2- عسكري
3- متقاعد`,

    remoteAllowanceCheck: `هل لديك بدل مناطق نائية؟

(يُخصم من راتبك الأساسي قبل الحسبة)

1- نعم
2- لا`,

    invalidRemoteAllowanceCheck: `الرجاء الرد على السؤال بالشكل الصحيح.

هل لديك بدل مناطق نائية؟

(يُخصم من راتبك الأساسي قبل الحسبة)

1- نعم
2- لا`,

    remoteAllowanceAmount: `أرسل قيمة بدل المناطق النائية بالأرقام فقط.

مثال:
2000`,

    invalidRemoteAllowanceAmount: `الرجاء كتابة قيمة البدل بالأرقام فقط.

مثال:
2000`,

    invalidPropertyCombo: `الرجاء الرد على السؤال بالشكل الصحيح.

1- نعم
2- لا`,

    propertyComboDeclinedDebt: `حسناً، نتابع إجراءات شراء المديونية حسب بياناتك (بدون باقة عقاري + شخصي).`,

    /** عند رفض عرض عقاري + شخصي (تمويل شخصي) */
    propertyComboDeclinedApology: `حسناً، نعتذر منك ونأسف على عدم خدمتك.`,

    realEstate: `هل لديك تمويل عقاري؟

اكتب رقم الخيار أو نص الإجابة:

1- عقاري مدعوم
2- عقاري غير مدعوم
3- لا يوجد عقاري
4- تمويل عقاري قديم قسطه 1667`,

    invalidRealEstate: `الرجاء الرد على السؤال بالشكل الصحيح.

هل لديك تمويل عقاري؟

اكتب رقم الخيار أو نص الإجابة:

1- عقاري مدعوم
2- عقاري غير مدعوم
3- لا يوجد عقاري
4- تمويل عقاري قديم قسطه 1667`,

    commitmentsWithOldMortgage: `أرسل إجمالي الالتزامات الشهرية بالأرقام فقط.

تنبيه: تم خصم قسط التمويل العقاري القديم (1667 ريال) مسبقاً — لا تدخله ضمن الالتزامات ولا تخصمه مرة أخرى.

مثال:
2500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidCommitmentsWithOldMortgage: `الرجاء كتابة الالتزامات بالأرقام فقط.

تذكير: قسط 1667 ريال للتمويل العقاري القديم مخصوم مسبقاً — أرسل باقي الالتزامات فقط.

مثال:
2500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    supportAmount: `أرسل قيمة الدعم العقاري الشهري بالأرقام فقط.

مثال:
1000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidSupportAmount: `الرجاء كتابة قيمة الدعم العقاري بالأرقام فقط.

مثال:
1000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    retiredAgeNotice: `تم اختيار: متقاعد

مع العلم: العمر المقبول لدينا 60 سنة.`,

    salaryCivilian: `أرسل راتبك الشهري بالأرقام فقط.

مثال:
4000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    salaryMilitary: `أرسل راتبك الشهري بالأرقام فقط.

مثال:
10000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidSalaryCivilian: `الرجاء كتابة الراتب بالأرقام فقط.

مثال:
4000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidSalaryMilitary: `الرجاء كتابة الراتب بالأرقام فقط.

مثال:
10000

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    commitments: `أرسل إجمالي الالتزامات الشهرية بالأرقام فقط.

مثال:
2500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    commitmentsDebtPurchase: `أرسل إجمالي الالتزامات الشهرية بالأرقام فقط
(جميع الأقساط عندك بدون قسط الشركة التي نشتري مديونيتها).

مثال:
3500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidCommitmentsDebtPurchase: `الرجاء كتابة إجمالي الالتزامات بالأرقام فقط
(جميع الأقساط عندك بدون قسط الشركة التي نشتري مديونيتها).

مثال:
3500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    invalidCommitments: `الرجاء كتابة الالتزامات بالأرقام فقط.

مثال:
2500

إذا حطيت رقم خطأ أرسل كلمة: إعادة`,

    propertySalary: `هل راتبك الشهري أكثر من 7000 ريال؟

اكتب رقم الخيار أو نص الإجابة:

1- نعم
2- لا`,

    invalidPropertySalary: `الرجاء الرد على السؤال بالشكل الصحيح.

هل راتبك الشهري أكثر من 7000 ريال؟

اكتب رقم الخيار أو نص الإجابة:

1- نعم
2- لا`,

    debtOver: `هل إيقاف الخدمات أو التعثرات تتجاوز 350 ألف ريال؟

اكتب رقم الخيار أو نص الإجابة:

1- نعم
2- لا`,

    invalidDebtOver: `الرجاء الرد على السؤال بالشكل الصحيح.

هل إيقاف الخدمات أو التعثرات تتجاوز 350 ألف ريال؟

اكتب رقم الخيار أو نص الإجابة:

1- نعم
2- لا`,

    rejectRetryFooter: `ملاحظة:
إذا كنت قد أدخلت البيانات بشكل خاطئ وترغب بإعادة المحاولة، أرسل الرقم:
1

تنبيه:
إعادة المحاولة متاحة مرة واحدة فقط.`,

    lowerAmountQuestion: `هل ترغب بمبلغ تمويل أقل؟

1- نعم
2- لا`,

    invalidLowerAmount: `الرجاء الرد على السؤال بالشكل الصحيح.

هل ترغب بمبلغ تمويل أقل؟

1- نعم
2- لا`,

    applicationMethod: `هل ترغب بالتقديم عن طريق موظف المبيعات أو زيارة الفرع؟

1- عن طريق موظف المبيعات
2- زيارة الفرع`,

    invalidApplicationMethod: `الرجاء الرد على السؤال بالشكل الصحيح.

هل ترغب بالتقديم عن طريق موظف المبيعات أو زيارة الفرع؟

1- عن طريق موظف المبيعات
2- زيارة الفرع`,

    invalidLowerAmountPick: `الرجاء اختيار رقم من القائمة أعلاه.`,

    orderNumberRecorded: `شكراً، تم تسجيل رقم الطلب في سجل العملاء.`,

    contactEmployeeQuestion: `هل ترغب بالتواصل مع الموظف؟

اكتب رقم الخيار أو نص الإجابة:

1- نعم
2- لا`,

    invalidContactEmployee: `الرجاء الرد على السؤال بالشكل الصحيح.

هل ترغب بالتواصل مع الموظف؟

1- نعم
2- لا`,

    debtPurchaseRules: `تنويه بخصوص شراء المديونية:

نشتري مديونية الشركات فقط مثل: إمكان، النايفات، اليسر
ونشتري مديونية واحدة فقط`,

    debtPurchaseAmount: `كم مبلغ شراء المديونية المطلوب؟

أرسل المبلغ بالأرقام فقط.

مثال:
20000`,

    invalidDebtPurchaseAmount: `الرجاء كتابة مبلغ شراء المديونية بالأرقام فقط.

مثال:
20000`,

    debtContinueQuestion: `هل تبي تكمل إجراءات شراء المديونية؟

1- نعم
2- لا`,

    invalidDebtContinue: `الرجاء الرد على السؤال بالشكل الصحيح.

هل تبي تكمل؟

1- نعم
2- لا`,

    debtDeclined: "شكراً لتواصلك. إذا رغبت لاحقاً اكتب: مرحبا",

  },

  /**
   * قوالب رسائل ديناميكية (تستخدم brand من الأعلى)
   * يتم استدعاؤها عبر lib/messages.js
   */
  templates: {
    assistantContact: (name, phone) =>
      `رقم المساعد — ${name}:
${phone}

ماجد`,

    serviceStopWelcome: (
      totalFormatted,
      propertyFormatted,
      personalFormatted
    ) =>
      `شروط إيقاف الخدمات:

• أقل راتب شهري: 7000 ريال
• ما عليك عقاري
• شركة تسددلك جميع التزاماتك
• في شركة تستخرج لك مثال
${totalFormatted} ريال
${propertyFormatted} ريال عقاري
${personalFormatted} ريال شخصي
كل عميل حسب راتبه وحسب حسبة البنك له يعني 60% كاش

سنرسل لك رقم المندوب المختص الآن.`,

    personalAmountOffer: (
      amountFormatted,
      installmentFormatted,
      termLabel,
      totalFormatted
    ) =>
      `مبلغ التمويل: ${amountFormatted}
مبلغ القسط: ${installmentFormatted}
المدة: ${termLabel}
الإجمالي: ${totalFormatted}

في حال السداد المبكر يتم احتساب فوايد 3 أقساط مقدم
باقي الأقساط ترجع رأس مال من غير فوايد`,

    lowerAmountsNumberedList: (lines) =>
      `اختر المبلغ المناسب:\n\n${lines}`,

    selectedAmountDetail: (
      amountFormatted,
      installmentFormatted,
      termLabel,
      totalFormatted
    ) =>
      `مبلغ التمويل: ${amountFormatted}
مبلغ القسط: ${installmentFormatted}
المدة: ${termLabel}
الإجمالي: ${totalFormatted}

في حال السداد المبكر يتم احتساب فوايد 3 أقساط مقدم
باقي الأقساط ترجع رأس مال من غير فوايد`,

    allowedLoanTermNotice: (termLabel) =>
      `المدة المسموحة لك: ${termLabel}`,

    personalRejectReason: (reasonKey) => {
      const fmt = (n) => Number(n).toLocaleString("en-US");
      const militaryMin =
        module.exports.limits.minSalaryByCategory.military;
      const civilianMin =
        module.exports.limits.minSalaryByCategory.civilian;
      const lines = {
        military_low_salary: `نعتذر منك الراتب أقل من المطلوب، الراتب المطلوب للعسكري من ${fmt(militaryMin)} ريال`,
        civilian_low_salary: `نعتذر منك الراتب أقل من المطلوب، راتب المدني من ${fmt(civilianMin)} ريال`,
        high_commitments: "نعتذر منك التزامك عالي",
        low_amount: "نعتذر منك المبلغ التقديري أقل من المطلوب",
        low_amount_and_commitments: "نعتذر منك التزامك عالي",
      };
      return lines[reasonKey] || "";
    },

    propertyComboOffer: (
      totalFormatted,
      propertyFormatted,
      personalFormatted
    ) =>
      `حلول تمويل أخرى
في حال رغبتك بسداد جميع التزاماتك واستخراج
عرض التمويل العقاري + الشخصي

في شركة تستخرج لك بعد ماتسددلك
مثال ${totalFormatted} ريال
${propertyFormatted} ريال عقاري
${personalFormatted} ريال شخصي

يعني 60% كاش حسب حسبتك بالبنك`,

    serviceStopQualifyQuestion: () =>
      `هل راتبك الأساسي 7000 وما عليك عقاري؟`,

    serviceStopPackageOffer: (
      totalFormatted,
      propertyFormatted,
      personalFormatted
    ) =>
      `الباقة المتاحة لك:

شركة تسدد لك جميع التزاماتك وتستخرج لك
مثال ${totalFormatted} ريال
${propertyFormatted} ريال عقاري
${personalFormatted} ريال شخصي

يعني 60% كاش حسب حسبتك بالبنك`,

    serviceStopTwoAgents: (phone1, phone2) => {
      const phones = visibleContactPhones(phone1, phone2);
      return `للتواصل مع موظف الشركة العقارية:\n\n${phones.join("\n")}\n\nمن طرف ماجد\nربي يسر أمرك`;
    },

    propertyComboAgentDirect: (phone1, phone2, footer) => {
      const phones = visibleContactPhones(phone1, phone2);
      return `للتواصل مع موظف الشركة العقارية:\n${phones.join("\n")}\n\n${footer}`;
    },

    debtPurchaseOffer: (
      debtFormatted,
      surplusFormatted,
      installmentFormatted
    ) =>
      `سداد المديونية: ${debtFormatted} ريال
الفائض الشخصي: ${surplusFormatted} ريال

القسط الشهري (على الإجمالي): ${installmentFormatted} ريال`,

    debtPurchaseComplete: (employeeName, employeePhone, portalUrl, letterCompany) =>
      `لإكمال طلب شراء المديونية:

تواصل مع الموظف ${employeeName}:
${employeePhone}

يرجى إحضار خطاب شراء مديونية (مثال: من شركة ${letterCompany})

رابط التقديم الإلكتروني:
${portalUrl}`,

    electronicApplication: (portalUrl, employeeName, employeePhone, salesCode) => {
      const code = String(salesCode || "SF1888").toLowerCase();
      return `تقديم إلكتروني

رابط التقديم:
${portalUrl}

*تنبيه: يرجى إضافة كود موظف المبيعات ${code} تجنباً لرفض الطلب*

بعد الانتهاء من التقديم أرسل لنا رقم الطلب (يبدأ بـ 101).

في حال السداد المبكر:
نأخذ فوائد 3 شهور مقدماً، والباقي من الفوائد خصم بالكامل.

أي استفسار أو تفاصيل كلم الموظف المختص ${employeeName}
رقم التواصل: ${employeePhone}`;
    },

    /** رد اختيار «عن طريق موظف المبيعات» بعد عرض التمويل */
    salesEmployeeApplication:
      "سيتم الرد عليك من خلال موظف المبيعات في أقرب وقت ممكن",

    /** رد اختيار «زيارة فرع» بعد عرض التمويل */
    branchVisitInfo: () =>
      `موقعنا/حائل معرض السديري للسيارات
عند حضورك اسأل عن الموظف ماجد`,

    employeeContact: (name, phone, contactLabel = "الموظف") =>
      `للتواصل مع ${contactLabel} ${name}:
${phone}

شاكرين تواصلكم.
ماجد`,

    serviceStopAgentContact: (agentName, agentPhone, attribution) =>
      `للتواصل مع المندوب ${agentName}:
${agentPhone}
${attribution || "من طرف ماجد"}`,

    serviceStopDeclined: () =>
      `نعتذر منك بالتوفيق
أي استفسارات حياك الله بأي وقت
الرد الآلي شغال بأي وقت إذا تبي تحسب لشخص آخر`,

    serviceStopContactQuestion: () =>
      `هل تبي رقم المندوب؟

1- نعم
2- لا`,

    invalidServiceStopContact: () =>
      `الرجاء الرد بالشكل الصحيح.

هل تبي رقم المندوب؟

1- نعم
2- لا`,

    applicationCompleteNoEmployee:
      "شكراً لك. بالتوفيق في إجراءات التقديم.\n\nماجد",

    propertySuccess: (phone, hint) =>
      `أنت مؤهل مبدئيًا للاستكمال.

فضلاً تواصل عبر الرقم التالي:
${phone}

وأرسل الرسالة التالية:
${hint}

أو أرسل لقطة شاشة من هذه المحادثة لاستكمال الإجراءات.`,

    serviceStopQualified: (agentName, agentPhone, hint) =>
      `أنت مؤهل مبدئيًا لاستكمال إجراءات إيقاف الخدمات.

للتواصل مع المندوب ${agentName}:
${agentPhone}

عند التواصل أرسل:
${hint}

أو أرسل لقطة شاشة من هذه المحادثة.`,

    temporaryError:
      "حدث خطأ مؤقت. الرجاء كتابة reset لإعادة المحاولة.",
  },
};

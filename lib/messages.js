/**
 * بناء الرسائل من CONFIG — لا منطق أعمال هنا.
 */
const CONFIG = require("../config");
const {
  buildLowerAmountTiers,
  calculateMonthlyInstallment,
  calculateTotalRepayment,
  formatMoney,
} = require("./calculations");

const { messages, templates, brand } = CONFIG;
const { loadSettingsForAccount } = require("./settings-store");
const {
  getStartMessageForAccount,
  getInvalidInquiryMessageForAccount,
} = require("./wa-account-agents");
const { getCurrentWaAccountId } = require("./current-wa-account");
const {
  resolveInterestRate,
  resolveJobCategory,
  formatInterestRate,
} = require("./interest-rate");
const { calculateDebtPurchaseOffer } = require("./debt-purchase");
const { getComboPackage } = require("./property-combo");

function personalAmountOfferMessage(session) {
  const rate = resolveInterestRate(session);
  const jobCategory = resolveJobCategory(session);
  const roundedAmount = session.roundedAmount;
  const months = resolveLoanTermMonths(session);
  const termYears =
    session?.loanTermYears > 0
      ? Number(session.loanTermYears)
      : Math.round(months / 12);
  const installment = calculateMonthlyInstallment(
    roundedAmount,
    rate,
    months,
    jobCategory
  );
  const total = calculateTotalRepayment(roundedAmount, rate, months);
  const body = templates.personalAmountOffer(
    formatMoney(roundedAmount),
    formatMoney(installment),
    formatLoanTermLabel(termYears),
    formatMoney(total)
  );

  session.interestRate = rate;
  session.jobCategory = jobCategory || session.jobCategory;
  return body;
}

function lowerAmountsNumberedListMessage(session, tiers) {
  const lines = tiers.map(
    (amount, index) => `${index + 1}- ${formatMoney(amount)}`
  );
  return templates.lowerAmountsNumberedList(lines.join("\n"));
}

function loanTermNumberedListMessage(years, intro) {
  const labels = { 1: "سنة", 2: "سنتين" };
  const lines = (Array.isArray(years) ? years : [])
    .map((year) => Number(year))
    .filter((year) => year > 0)
    .map((year) => `${year}- ${labels[year] || `${year} سنوات`}`);
  const head = String(intro || "اختر عدد السنوات:").trim();
  return `${head}\n\n${lines.join("\n")}`;
}

function formatLoanTermLabel(years) {
  const y = Number(years);
  if (y === 1) return "سنة واحدة";
  if (y === 2) return "سنتين";
  return `${y} سنوات`;
}

function allowedLoanTermNoticeMessage(years) {
  return templates.allowedLoanTermNotice(formatLoanTermLabel(years));
}

function resolveLoanTermMonths(session) {
  if (session?.loanTermMonths > 0) return Number(session.loanTermMonths);
  if (session?.loanTermYears > 0) return Number(session.loanTermYears) * 12;
  return CONFIG.financing.loanTermMonths || 60;
}

function selectedAmountDetailMessage(session, amount) {
  const rate = resolveInterestRate(session);
  const jobCategory = resolveJobCategory(session);
  const months = resolveLoanTermMonths(session);
  const termYears =
    session?.loanTermYears > 0
      ? Number(session.loanTermYears)
      : Math.round(months / 12);
  const installment = calculateMonthlyInstallment(
    amount,
    rate,
    months,
    jobCategory
  );
  const total = calculateTotalRepayment(amount, rate, months);
  return templates.selectedAmountDetail(
    formatMoney(amount),
    formatMoney(installment),
    formatLoanTermLabel(termYears),
    formatMoney(total)
  );
}

function getContactSettings(session) {
  const waId = session?.waAccountId || getCurrentWaAccountId() || "majed";
  return loadSettingsForAccount(waId);
}

function getPersonalAgentContact(session) {
  const settings = getContactSettings(session);
  if (session?.comboPackage) {
    return {
      name: settings.propertyComboAgentName,
      phone: settings.propertyComboAgentPhone,
    };
  }
  return {
    name: settings.personalAgentName,
    phone: settings.personalAgentPhone,
  };
}

/** اسم ورقم التواصل حسب المسار (شخصي / فرع / باقة عقاري+شخصي / إيقاف خدمات) */
function resolveEmployeeContact(session) {
  const settings = getContactSettings(session);
  if (isServiceStopSession(session)) {
    return {
      name: settings.serviceStopAgentName,
      phone: settings.serviceStopAgentPhone,
      label: "المندوب",
    };
  }
  if (session?.comboPackage) {
    return {
      name: settings.propertyComboAgentName,
      phone: settings.propertyComboAgentPhone,
      label: "المندوب",
    };
  }
  if (session?.applicationMethod === "branch") {
    return {
      name: settings.branchEmployeeName,
      phone: settings.branchEmployeePhone,
      label: "الموظف",
    };
  }
  return {
    name: settings.personalAgentName,
    phone: settings.personalAgentPhone,
    label: "الموظف",
  };
}

function captureContactOnSession(session, deliveryKind) {
  if (!session) return;
  const settings = getContactSettings(session);
  let name = null;
  let phone = null;
  let delivery = deliveryKind;

  switch (deliveryKind) {
    case "electronic":
      delivery = "electronic_link";
      if (session.comboPackage) {
        name = settings.propertyComboAgentName;
        phone = settings.propertyComboAgentPhone;
      } else {
        name = settings.personalAgentName;
        phone = settings.personalAgentPhone;
      }
      session.portalUrl = settings.portalUrl || null;
      break;
    case "combo_agent": {
      name = settings.propertyComboAgentName || "المسؤول العقاري";
      const comboPhones = resolvePropertyComboPhones(session);
      phone = [comboPhones.phone1, comboPhones.phone2]
        .filter(Boolean)
        .filter((p, i, arr) => arr.indexOf(p) === i)
        .join(" / ");
      delivery = "agent_direct";
      break;
    }
    case "debt_complete":
      name = settings.personalAgentName;
      phone = settings.personalAgentPhone;
      delivery = "electronic_link";
      session.portalUrl = settings.portalUrl || null;
      break;
    case "service_stop":
      name = settings.serviceStopAgentName;
      phone = settings.serviceStopAgentPhone;
      delivery = "agent_direct";
      break;
    case "branch":
      name = settings.branchEmployeeName;
      phone = settings.branchEmployeePhone;
      delivery = "branch";
      break;
    case "employee":
    default: {
      const c = resolveEmployeeContact(session);
      name = c.name;
      phone = c.phone;
      delivery = deliveryKind === "branch" ? "branch" : "phone";
      break;
    }
  }

  applyContactToSession(session, name, phone, delivery);
}

function applyContactToSession(session, name, phone, delivery) {
  session.contactAgentName = name || null;
  session.contactAgentPhone = phone || null;
  session.contactDelivery = delivery || null;
}

function isCivilianLikeCategory(session) {
  const cat = resolveJobCategory(session);
  return cat === "civilian" || cat === "retired";
}

function militaryFinancingUnavailableMessage() {
  return messages.militaryFinancingUnavailable;
}

function privateFinancingUnavailableMessage() {
  return messages.privateFinancingUnavailable;
}

function salaryMessage(session) {
  return isCivilianLikeCategory(session)
    ? messages.salaryCivilian
    : messages.salaryMilitary;
}

function invalidSalaryMessage(session) {
  return isCivilianLikeCategory(session)
    ? messages.invalidSalaryCivilian
    : messages.invalidSalaryMilitary;
}

function salesCodeFromPortalUrl(portalUrl) {
  const m = String(portalUrl || "").match(/[?&]DSA=([A-Za-z0-9]+)/i);
  return m ? m[1] : "SF1888";
}

function electronicApplicationMessage(session) {
  const settings = getContactSettings(session);
  const contact = getPersonalAgentContact(session);
  return templates.electronicApplication(
    settings.portalUrl,
    contact.name,
    contact.phone,
    salesCodeFromPortalUrl(settings.portalUrl)
  );
}

function salesEmployeeApplicationMessage() {
  return (
    templates.salesEmployeeApplication ||
    "سيتم الرد عليك من خلال موظف المبيعات في أقرب وقت ممكن"
  );
}

function isServiceStopSession(session) {
  return session?.inquiryType === "إيقاف خدمات";
}

function branchVisitMessage() {
  const fn = templates.branchVisitInfo;
  if (typeof fn === "function") return fn();
  return `موقعنا/حائل معرض السديري للسيارات
عند حضورك اسأل عن الموظف ماجد`;
}

function employeeContactMessage(session) {
  const settings = getContactSettings(session);
  if (isServiceStopSession(session)) {
    const attribution =
      settings.serviceStopContactHint || "من طرف ماجد";
    return templates.serviceStopAgentContact(
      settings.serviceStopAgentName,
      settings.serviceStopAgentPhone,
      attribution
    );
  }
  if (session?.applicationMethod === "branch") {
    return branchVisitMessage();
  }
  const { name, phone, label } = resolveEmployeeContact(session);
  return templates.employeeContact(name, phone, label);
}

function propertyFinalMessage(session) {
  const settings = getContactSettings(session);
  if (isServiceStopSession(session)) {
    return templates.serviceStopQualified(
      settings.serviceStopAgentName,
      settings.serviceStopAgentPhone,
      settings.serviceStopContactHint
    );
  }
  return templates.propertySuccess(brand.contactPhone, brand.contactHint);
}

function serviceStopWelcomeMessage() {
  const build =
    templates.serviceStopWelcome || messages.serviceStopWelcome;
  if (typeof build !== "function") {
    throw new Error("serviceStopWelcome template missing");
  }
  const pkg = CONFIG.comboPackage;
  return build(
    formatMoney(pkg.totalExample),
    formatMoney(pkg.propertyAmount),
    formatMoney(pkg.personalAmount)
  );
}

function serviceStopQualifyQuestionMessage() {
  const fn =
    templates.serviceStopQualifyQuestion ||
    (() => "هل راتبك الأساسي 7000 وما عليك عقاري؟");
  return fn();
}

function serviceStopPackageMessage() {
  const build =
    templates.serviceStopPackageOffer || templates.propertyComboOffer;
  const pkg = CONFIG.comboPackage;
  return build(
    formatMoney(pkg.totalExample),
    formatMoney(pkg.propertyAmount),
    formatMoney(pkg.personalAmount)
  );
}

function serviceStopTwoAgentsMessage() {
  const phones = (
    CONFIG.financing.serviceStopContactPhones || ["0566817985"]
  )
    .map((phone) => String(phone || "").trim())
    .filter(Boolean);
  const fn =
    templates.serviceStopTwoAgents ||
    ((a, b) => {
      const lines = [a, b].map((phone) => String(phone || "").trim()).filter(Boolean);
      return `للتواصل مع موظف الشركة العقارية:\n\n${lines.join("\n")}\n\nمن طرف ماجد`;
    });
  return fn(phones[0] || "", phones[1] || "");
}

function serviceStopContactQuestionMessage() {
  return templates.serviceStopContactQuestion();
}

function serviceStopDeclinedMessage() {
  return templates.serviceStopDeclined();
}

function invalidServiceStopContactMessage() {
  return templates.invalidServiceStopContact();
}

function debtPurchaseOfferMessage(offer) {
  const body = templates.debtPurchaseOffer(
    formatMoney(offer.debtAmount),
    formatMoney(offer.surplus),
    formatMoney(offer.installment)
  );
  return body;
}

function debtPurchaseCompleteMessage(session) {
  const settings = getContactSettings(session);
  const letterCompany = CONFIG.debtPurchase.letterCompanyExample;
  return templates.debtPurchaseComplete(
    settings.personalAgentName,
    settings.personalAgentPhone,
    settings.portalUrl,
    letterCompany
  );
}

function resolvePropertyComboPhones(session) {
  const settings = getContactSettings(session);
  const defaults = (
    CONFIG.financing.propertyComboAgentPhones || ["0566817985"]
  )
    .map((phone) => String(phone || "").trim())
    .filter(Boolean);
  const phone1 =
    settings.propertyComboAgentPhone ||
    defaults[0] ||
    "0566817985";
  const phone2 = String(
    settings.propertyComboAgentPhone2 || defaults[1] || ""
  ).trim();
  return { phone1, phone2: phone2 === phone1 ? "" : phone2 };
}

function propertyComboAgentMessage(session) {
  const settings = getContactSettings(session);
  const { phone1, phone2 } = resolvePropertyComboPhones(session);
  const footer =
    settings.propertyComboContactFooter ||
    CONFIG.financing.propertyComboContactFooter ||
    "من طرف ماجد\nبالتوفيق ربي ييسر أمرك";
  return templates.propertyComboAgentDirect(phone1, phone2, footer);
}

/** @deprecated */
function propertyComboAcceptedMessage() {
  return propertyComboAgentMessage();
}

function invalidAgentContactMessage() {
  return templates.invalidServiceStopContact();
}

function salaryPolicyNoteMessage() {
  const fn = messages.salaryPolicyNote;
  return typeof fn === "function" ? fn() : String(fn || "");
}

function withInquiryFooter(body) {
  const footer = messages.inquiryMenuFooter || "";
  return `${body}${footer}`;
}

/** @deprecated */
function personalFinalMessage(amount, _jobLabel, interestRate) {
  return personalAmountOfferMessage({
    roundedAmount: amount,
    interestRate,
  });
}

function personalRejectReasonMessage(reasonKey) {
  if (!reasonKey) return null;
  const fn =
    templates.personalRejectReason || templates.personalRejectBeforeCombo;
  if (!fn) return null;
  const text = fn(reasonKey);
  return text || null;
}

/** @deprecated */
function personalRejectBeforeComboMessage(reasonKey) {
  return personalRejectReasonMessage(reasonKey);
}

function notQualifiedWithRetryMessage(reasonKey) {
  const apology =
    personalRejectReasonMessage(reasonKey) || "نعتذر منك";
  const footer = messages.rejectRetryFooter || "";
  return footer ? `${apology}\n\n${footer}` : apology;
}

function notQualifiedFinalMessage(reasonKey) {
  return personalRejectReasonMessage(reasonKey) || "نعتذر منك";
}

function propertyComboOfferMessage(_session) {
  const pkg = CONFIG.comboPackage;
  return templates.propertyComboOffer(
    formatMoney(pkg.totalExample),
    formatMoney(pkg.propertyAmount),
    formatMoney(pkg.personalAmount)
  );
}

module.exports = {
  startMessage: () => getStartMessageForAccount(messages.start),
  pauseChatAutoReplyMessage: () => messages.pauseChatAutoReply,
  invalidInquiryTypeMessage: () =>
    getInvalidInquiryMessageForAccount(messages.invalidInquiryType),
  invalidFinanceTypeMessage: () =>
    getInvalidInquiryMessageForAccount(messages.invalidInquiryType),
  debtPurchaseInfoMessage: () => withInquiryFooter(brand.debtPurchaseInfo),
  workingHoursMessage: () => brand.workingHours,
  locationInfoMessage: () => brand.locationInfo,
  salaryPolicyNoteMessage,
  assistantContactMessage: () => {
    const settings = getContactSettings(null);
    return withInquiryFooter(
      templates.assistantContact(
        settings.personalAgentName,
        settings.personalAgentPhone
      )
    );
  },
  militaryFinancingUnavailableMessage,
  privateFinancingUnavailableMessage,
  jobTypeMessage: () => messages.jobType,
  invalidJobTypeMessage: () => messages.invalidJobType,
  realEstateMessage: () => messages.realEstate,
  invalidRealEstateMessage: () => messages.invalidRealEstate,
  supportAmountMessage: () => messages.supportAmount,
  invalidSupportAmountMessage: () => messages.invalidSupportAmount,
  retiredAgeNoticeMessage: () => messages.retiredAgeNotice,
  salaryMessage,
  invalidSalaryMessage,
  commitmentsMessage: (session) => {
    if (session?.flow === "debt_purchase") {
      return messages.commitmentsDebtPurchase;
    }
    if (session?.realEstate === "old") {
      return messages.commitmentsWithOldMortgage;
    }
    return messages.commitments;
  },
  invalidCommitmentsMessage: (session) => {
    if (session?.flow === "debt_purchase") {
      return messages.invalidCommitmentsDebtPurchase;
    }
    if (session?.realEstate === "old") {
      return messages.invalidCommitmentsWithOldMortgage;
    }
    return messages.invalidCommitments;
  },
  propertySalaryQuestion: () => messages.propertySalary,
  invalidPropertySalaryQuestion: () => messages.invalidPropertySalary,
  serviceStopWelcomeMessage,
  serviceStopQualifyQuestionMessage,
  serviceStopPackageMessage,
  serviceStopTwoAgentsMessage,
  debtOverQuestion: () => messages.debtOver,
  invalidDebtOverQuestion: () => messages.invalidDebtOver,
  nonTextMessage: () => messages.nonText,
  notQualifiedWithRetryMessage,
  notQualifiedFinalMessage,
  remoteAllowanceCheckMessage: () => messages.remoteAllowanceCheck,
  invalidRemoteAllowanceCheckMessage: () => messages.invalidRemoteAllowanceCheck,
  remoteAllowanceAmountMessage: () => messages.remoteAllowanceAmount,
  invalidRemoteAllowanceAmountMessage: () => messages.invalidRemoteAllowanceAmount,
  personalRejectReasonMessage,
  personalRejectBeforeComboMessage,
  propertyComboOfferMessage,
  militaryComboOfferMessage: propertyComboOfferMessage,
  invalidPropertyComboMessage: () => messages.invalidPropertyCombo,
  propertyComboDeclinedDebtMessage: () => messages.propertyComboDeclinedDebt,
  propertyComboDeclinedApologyMessage: () => messages.propertyComboDeclinedApology,
  invalidMilitaryComboMessage: () => messages.invalidPropertyCombo,
  propertyComboAgentMessage,
  propertyComboAcceptedMessage,
  militaryComboAcceptedMessage: propertyComboAgentMessage,
  debtPurchaseRulesMessage: () => messages.debtPurchaseRules,
  debtPurchaseAmountMessage: () => messages.debtPurchaseAmount,
  invalidDebtPurchaseAmountMessage: () => messages.invalidDebtPurchaseAmount,
  debtPurchaseOfferMessage,
  debtContinueQuestionMessage: () => messages.debtContinueQuestion,
  invalidDebtContinueMessage: () => messages.invalidDebtContinue,
  debtPurchaseCompleteMessage,
  debtDeclinedMessage: () => messages.debtDeclined,
  personalAmountOfferMessage,
  lowerAmountsNumberedListMessage,
  loanTermNumberedListMessage,
  selectedAmountDetailMessage,
  allowedLoanTermNoticeMessage,
  invalidLowerAmountMessage: () => messages.invalidLowerAmount,
  invalidLowerAmountPickMessage: () => messages.invalidLowerAmountPick,
  afterSalesEarlyPayoffMessage: () =>
    messages.afterSalesEarlyPayoff ||
    `تم اختيار: سداد مبكر

أرسل البيانات التالية:
1- الاسم الثلاثي
2- رقم الهوية
3- رقم الجوال المسجل لدينا`,
  afterSalesCollectionIssueMessage: () =>
    messages.afterSalesCollectionIssue ||
    `تم اختيار: مشكلة بالتحصيل

أرسل:
1- اسمك الثلاثي
2- سجلك المدني
3- اشرح مشكلتك`,
  afterSalesComplaintMessage: () =>
    messages.afterSalesComplaint ||
    `تم اختيار: شكاوى

أرسل:
1- اسمك الثلاثي
2- سجلك المدني`,
  afterSalesDetailsReceivedMessage: () =>
    messages.afterSalesDetailsReceived ||
    `تم استلام طلبك، بيتواصل معك الموظف ماجد قريباً.
رقم التواصل: 0507009290`,
  companySearchPromptMessage: () =>
    messages.companySearchPrompt ||
    `أرسل اسم الشركة للبحث في قائمة الشركات المعتمدة
أو جزء منها.

مثال:
ارامكس، المراعي، ارامكو، سابك، بنك الاهلي`,
  companyNotFoundMessage: () =>
    messages.companyNotFound ||
    `نعتذر منك، الشركة غير موجودة ضمن قائمة الشركات المعتمدة.`,
  companyApprovedMessage: (companyName) => {
    const fn = messages.companyApproved;
    if (typeof fn === "function") return fn(companyName);
    return `تم اعتماد الجهة:\n${companyName}`;
  },
  applicationMethodMessage: () => messages.applicationMethod,
  invalidApplicationMethodMessage: () => messages.invalidApplicationMethod,
  electronicApplicationMessage,
  salesEmployeeApplicationMessage,
  branchVisitMessage,
  contactEmployeeQuestionMessage: () => messages.contactEmployeeQuestion,
  serviceStopContactQuestionMessage,
  serviceStopDeclinedMessage,
  invalidServiceStopContactMessage,
  invalidAgentContactMessage,
  invalidContactEmployeeMessage: () => messages.invalidContactEmployee,
  employeeContactMessage,
  captureContactOnSession,
  applicationCompleteNoEmployeeMessage: () =>
    templates.applicationCompleteNoEmployee,
  personalFinalMessage,
  propertyFinalMessage,
  temporaryErrorMessage: () => templates.temporaryError,
  orderNumberRecordedMessage: () =>
    CONFIG.messages.orderNumberRecorded ||
    "شكراً، تم تسجيل رقم الطلب في سجل العملاء.",
};

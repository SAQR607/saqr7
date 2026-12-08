import { useLanguage } from "@/i18n";
import LegalPage, { type LegalSection } from "./LegalPage";

/**
 * Refund policy (M9) — matches what the code enforces: a 14-day request
 * window on paid orders, owner review (manual transfers have no automatic
 * gateway reversal), and the exact consequences of each outcome.
 * Draft for owner review before launch.
 */

const UPDATED = "2026-12-08";

const EN: LegalSection[] = [
  {
    heading: "14-day refund window",
    body: `You can request a refund within 14 days of the payment date from the Orders section of your dashboard. Requests made after the window cannot be accepted — the course stays available to you. Consultation deposits follow the cancellation window shown on each booking type instead.`,
  },
  {
    heading: "How to request",
    body: `Open the order in your dashboard and use the refund request button there (or contact us through the support inbox). We review every request manually — this is how we prevent fraud, so a decision may take a few business days.`,
  },
  {
    heading: "XPay card/wallet payments",
    body: `For payments made through XPay, an approved refund is submitted back to the original payment method through XPay. Settlement time depends on XPay and your bank/wallet, typically a few business days after we submit it. The refund status in your dashboard shows what was actually submitted — we never claim money has moved before it has.`,
  },
  {
    heading: "Manual wallet / InstaPay transfers",
    body: `Transfers you sent directly and that the owner verified manually are refunded by bank/wallet transfer to the account you sent from (or another account you provide). Because there is no automatic gateway reversal, this is completed manually by the owner and may take longer.`,
  },
  {
    heading: "When access ends",
    body: `When a refund is approved and completed, the related course enrollment or live seat is revoked. Live-session seats released this way become available to other students. Partial refunds are not offered for partial consumption; the refund covers the whole order.`,
  },
  {
    heading: "Live training and consultations",
    body: `If a live program is cancelled by us, registered participants choose a full refund or transfer to the new dates. If you cancel a consultation before its free-cancellation window, the paid deposit is refunded; cancelling later or not showing up may forfeit the deposit, as stated at booking.`,
  },
  {
    heading: "Non-refundable cases",
    body: `Refunds are not available for completed consultations, for abuse of the platform (account sharing, fraud), or outside the 14-day window. If you believe a charge was made in error, contact us and we will investigate.`,
  },
];

const AR: LegalSection[] = [
  {
    heading: "نافذة الاسترداد 14 يومًا",
    body: `يمكنك طلب استرداد خلال 14 يومًا من تاريخ الدفع من قسم الطلبات في لوحتك. لا يمكن قبول الطلبات بعد انتهاء النافذة — تبقى الدورة متاحة لك. عربونات الاستشارات تحكمها نافذة الإلغاء المعروضة على كل نوع حجز بدلاً من ذلك.`,
  },
  {
    heading: "كيف تطلب الاسترداد",
    body: `افتح الطلب في لوحتك واستخدم زر طلب الاسترداد هناك (أو راسلنا عبر تذاكر الدعم). نراجع كل طلب يدويًا — هذا cáchنا لمنع الاحتيال، وقد يستغرق القرار بضعة أيام عمل.`,
  },
  {
    heading: "مدفوعات XPay (بطاقة/محفظة)",
    body: `لمدفوعات XPay يُقدَّم الاسترداد المعتمد إلى وسيلة الدفع الأصلية عبر XPay. يعتمد وقت التسليم على XPay وبنكك/محفظتك، وعادة بضعة أيام عمل بعد إرسال الطلب. حالة الاسترداد في لوحتك تعرض ما تم إرساله فعليًا — لا ندّعي تحويل أي مبلغ قبل حدوثه.`,
  },
  {
    heading: "التحويلات اليدوية (محفظة/InstaPay)",
    body: `التحويلات التي أرسلتها مباشرة وتحقق منها المالك يدويًا تُعاد بتحويل بنكي/محفظة إلى الحساب الذي أرسلت منه (أو حساب آخر تزوّده. ولعدم وجود إلغاء آلي عبر بوابة، يُنفّذها المالك يدويًا وقد تستغرق وقتًا أطول.`,
  },
  {
    heading: "متى ينتهي الوصول",
    body: `عند اعتماد الاسترداد وإتمامه تُلغى حصة الدورة أو المقعد المباشر المرتبط. مقاعد الجلسات المباشرة المُلغاة بذلك تعود متاحة لطلاب آخرين. لا نقدم استردادًا جزئيًا لاستهلاك جزئي؛ الاسترداد يشمل الطلب بالكامل.`,
  },
  {
    heading: "التدريب المباشر والاستشارات",
    body: `إذا ألغينا برنامجًا مباشرًا، يختار المسجّلون استرداد كاملًا أو نقلًا إلى المواعيد الجديدة. وإذا ألغوت استشارة قبل نافذة الإلغاء المجاني يُعاد العربون المدفوع؛ الإلغاء بعدها أو عدم الحضور قد يُسقط العربون كما هو موضح عند الحجز.`,
  },
  {
    heading: "حالات غير قابلة للاسترداد",
    body: `لا استرداد لاستشارات منفّذة، ولا لإساءة استخدام المنصة (مشاركة حساب، احتيال)، ولا خارج نافذة 14 يومًا. إذا كنت تعتقد أن الخصم كان خطأً راسلنا وسنحقق.`,
  },
];

export default function Refunds() {
  const { lang } = useLanguage();
  return (
    <LegalPage
      title={lang === "ar" ? "سياسة الاسترداد" : "Refund Policy"}
      updated={lang === "ar" ? `آخر تحديث: ${UPDATED}` : `Last updated: ${UPDATED}`}
      sections={lang === "ar" ? AR : EN}
    />
  );
}

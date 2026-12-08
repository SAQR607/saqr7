import { useLanguage } from "@/i18n";
import LegalPage, { type LegalSection } from "./LegalPage";

/**
 * Terms of service (M9) — written against what the platform actually
 * enforces: one-time EGP payments, lifetime course access after verified
 * payment, computed live seats, snapshot cancellation windows.
 * Draft for owner review before launch.
 */

const UPDATED = "2026-12-08";

const EN: LegalSection[] = [
  {
    heading: "Who we are",
    body: `These terms govern your use of saqr7.tech (the "Platform"), operated by Ibrahim Ahmed | SAQR ("we"). By creating an account or purchasing anything on the Platform you agree to them.`,
  },
  {
    heading: "Accounts",
    body: `You must provide accurate information and keep your credentials private; you are responsible for activity under your account. One person per account, and a verified email address is required before purchases. Contact us through the support inbox if you suspect unauthorized use.`,
  },
  {
    heading: "Prices and payment",
    body: `All prices are in Egyptian pounds (EGP) and are shown before checkout. Purchases are one-time payments — there are no subscriptions and no recurring charges. An order is confirmed only after the payment is verified (an XPay payment, or the owner's manual verification of a wallet/InstaPay transfer). A receipt upload alone is not proof of payment. Coupons apply the discount shown at checkout and have no cash value.`,
  },
  {
    heading: "Course access",
    body: `A verified payment grants lifetime access to the purchased recorded course for as long as the Platform operates. Access is personal and non-transferable: sharing, redistributing or recording our content is not allowed. Refunds are governed by the Refund Policy.`,
  },
  {
    heading: "Live training and consultations",
    body: `Live programs have limited seats; your seat is confirmed only when your registration or payment is confirmed. Schedules may be adjusted with notice; recordings are shared with registered participants when available.
Consultations are confirmed once the due amount (deposit or full price) is paid. Every consultation type shows its free-cancellation window before you book — cancelling before that window is free, later cancellations and no-shows may forfeit the deposit, as stated on the booking.`,
  },
  {
    heading: "Acceptable use",
    body: `Do not abuse the Platform (attacks, scraping, fraud, impersonation), do not share accounts, and use support and contact channels respectfully. We may suspend accounts used to violate these terms.`,
  },
  {
    heading: "Content and intellectual property",
    body: `Platform content (courses, videos, articles, branding) belongs to Ibrahim Ahmed | SAQR or its licensors. Student questions and support messages remain yours but may be used to improve the Platform.`,
  },
  {
    heading: "Liability and changes",
    body: `The Platform is provided "as is" to the extent permitted by law; we are not liable for indirect or consequential damages, and our total liability is limited to the amount you paid for the relevant purchase. We may update these terms; material changes will be announced on the site. Questions go through the contact form or support inbox.`,
  },
];

const AR: LegalSection[] = [
  {
    heading: "من نحن",
    body: `تحكم هذه الشروط استخدامك لموقع saqr7.tech ("المنصة") التابع لإبراهيم أحمد | سقر. بإنشائك حسابًا أو شرائك أي شيء من المنصة فإنك توافق عليها.`,
  },
  {
    heading: "الحسابات",
    body: `يجب تقديم بيانات صحيحة والإبقاء على بيانات الدخول سرية؛ وأنت مسؤول عن النشاط تحت حسابك. حساب لكل شخص، ويُشترط تأكيد البريد الإلكتروني قبل الشراء. راسلنا عبر تذاكر الدعم إذا اشتبهت في استخدام غير مصرح به.`,
  },
  {
    heading: "الأسعار والدفع",
    body: `جميع الأسعار بالجنيه المصري وتُعرض قبل إتمام الشراء. المشتريات دفعات مرة واحدة — لا اشتراكات ولا خصم متكرر. يُعتمد الطلب فقط بعد التحقق من الدفع (دفعة XPay، أو تحقق المالك اليدوي من تحويل محفظة/InstaPay). رفع الإيصال وحده ليس دليل دفع. تُطبق كوبونات الخصم كما يظهر عند الشراء وبدون قيمة نقدية.`,
  },
  {
    heading: "الوصول إلى الدورات",
    body: `منحك الدفع المُتحقق منه وصولًا دائمًا إلى الدورة المسجّلة المشتراة ما دامت المنصة تعمل. الوصول شخصي وغير قابل للنقل: يُمنع مشاركة المحتوى أو إعادة توزيعه أو تسجيله. سياسة الاسترداد تحكم طلبات الاسترجاع.`,
  },
  {
    heading: "التدريب المباشر والاستشارات",
    body: `للبرامج المباشرة مقاعد محدودة؛ يُؤكَّد مقعدك فقط عند تأكيد التسجيل أو الدفع. قد يُعدَّل الجدول مع إشعار، وتُشارك التسجيلات مع المسجّلين عند توفرها.
تُؤكَّد الاستشارة بعد سداد المستحق (العربون أو السعر الكامل). كل نوع استشارة يعرض نافذة الإلغاء المجاني قبل الحجز — الإلغاء قبلها مجاني، وما بعدها أو عدم الحضور قد يُسقط العربون كما هو موضح في الحجز.`,
  },
  {
    heading: "الاستخدام المقبول",
    body: `لا تسيء استخدام المنصة (هجمات، نسخ محتوى، احتيال، انتحال)، ولا تشارك الحسابات، وكن محترمًا في قنوات الدعم والتواصل. قد نعلّق حسابات تنتهك هذه الشروط.`,
  },
  {
    heading: "المحتوى والملكية الفكرية",
    body: `محتوى المنصة (الدورات والفيديوهات والمقالات والهوية) ملك لإبراهيم أحمد | سقر أو مرخّصيه. أسئلة الطلاب ورسائل الدعم تبقى ملكك لكن يجوز استخدامها لتحسين المنصة.`,
  },
  {
    heading: "المسؤولية والتعديلات",
    body: `تُقدَّم المنصة "كما هي" ضمن حدود القانون؛ لسنا مسؤولين عن الأضرار غير المباشرة، ومسؤوليتنا المحصّلة محدودة بمبلغ الشراء المعني. يجوز تعديل هذه الشروط مع إعلان التغييرات الجوهرية على الموقع. الأسئلة عبر نموذج التواصل أو تذاكر الدعم.`,
  },
];

export default function Terms() {
  const { lang } = useLanguage();
  return (
    <LegalPage
      title={lang === "ar" ? "شروط الاستخدام" : "Terms of Service"}
      updated={lang === "ar" ? `آخر تحديث: ${UPDATED}` : `Last updated: ${UPDATED}`}
      sections={lang === "ar" ? AR : EN}
    />
  );
}

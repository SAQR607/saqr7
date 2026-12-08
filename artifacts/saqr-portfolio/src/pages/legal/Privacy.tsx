import { useLanguage } from "@/i18n";
import LegalPage, { type LegalSection } from "./LegalPage";

/**
 * Privacy policy (M9) — describes what the platform ACTUALLY does with data
 * (hashed sessions, XPay-handled card data, private payment proofs, Resend
 * email, Telegram alerts). Draft for owner review before launch.
 */

const UPDATED = "2026-12-08";

const EN: LegalSection[] = [
  {
    heading: "What we collect",
    body: `• Account data: your name and email address. Your password is stored only as a salted cryptographic hash — it cannot be read back.
• Payment records: order amounts, currency (EGP), status and payment references. Card and wallet credentials are NEVER entered on our servers — payments are processed by XPay on their own pages.
• Payment proofs: for wallet/InstaPay transfers you may upload a receipt image. These are stored privately and reviewed only by the site owner to verify a transfer.
• Learning data: which lessons you watched and how far, so the dashboard can resume where you stopped.
• Bookings and support: consultation bookings, support ticket messages and contact-form submissions (forwarded to the owner's Telegram chat).`,
  },
  {
    heading: "Cookies and local storage",
    body: `We use one httpOnly session cookie to keep you signed in, and local storage only for interface preferences (theme, language, dismissed announcements). We do not run advertising trackers.`,
  },
  {
    heading: "How we use it",
    body: `To deliver purchased courses and sessions, process and verify payments, prevent abuse (rate limiting), send transactional messages (email confirmations, reminders, ticket replies) and answer support requests. We do not sell your data.`,
  },
  {
    heading: "Who processes it",
    body: `• XPay — payments.
• Resend — transactional email.
• Telegram — owner alerts and contact-form delivery.
• Cloudflare R2 — video storage and payment-proof files (when configured).
Each receives only what its task requires.`,
  },
  {
    heading: "Retention",
    body: `Account data is kept while your account is active. Financial records (orders, invoices, payment transactions) are retained as required for accounting and dispute handling. You can ask for deletion of your account and non-financial data through the support inbox.`,
  },
  {
    heading: "Your rights",
    body: `You can view your orders and invoices in your dashboard at any time, correct your display name in account settings, and request access to or deletion of your data by opening a support ticket or using the contact form.`,
  },
];

const AR: LegalSection[] = [
  {
    heading: "ما نجمعه",
    body: `• بيانات الحساب: اسمك وبريدك الإلكتروني. تُخزَّن كلمة المرور كتجزئة تشفيرية فقط — لا يمكن قراءتها أو استرجاعها.
• سجلات الدفع: مبالغ الطلبات والعملة (جنيه مصري) والحالة ومراجع الدفع. بيانات البطاقات والمحافظ لا تُدخل على خوادمنا إطلاقًا — الدفع يتم عبر صفحات XPay الخاصة بها.
• إثباتات الدفع: قد ترفع صورة إيصال لتحويل محفظة/InstaPay. تُخزَّن بسرية ويطّلع عليها مالك الموقع فقط للتحقق من التحويل.
• بيانات التعلّم: الدروس التي شاهدتها ومدى تقدمك، لكي تتابع من حيث توقفت في لوحتك.
• الحجوزات والدعم: مواعيد الاستشارات ورسائل تذاكر الدعم ورسائل نموذج التواصل (تُحوَّل إلى دردشة مالك الموقع في تيليجرام).`,
  },
  {
    heading: "الكوكيز والتخزين المحلي",
    body: `نستخدم كوكي جلسة واحد (httpOnly) لبقائك مسجّل الدخول، وتخزينًا محليًا لتفضيلات الواجهة فقط (المظهر، اللغة، إغلاق الإعلانات). لا نستخدم متتبعات إعلانية.`,
  },
  {
    heading: "كيف نستخدم البيانات",
    body: `لتوصيل الدورات والجلسات المشتراة، ومعالجة الدفع والتحقق منه، ومنع سوء الاستخدام (تحديد المعدل)، وإرسال رسائل تشغيلية (تأكيدات وتذكيرات وردود الدعم)، والرد على طلبات الدعم. لا نبيع بياناتك.`,
  },
  {
    heading: "من يعالجها",
    body: `• XPay — المدفوعات.
• Resend — البريد التشغيلي.
• تيليجرام — تنبيهات المالك ورسائل نموذج التواصل.
• Cloudflare R2 — تخزين الفيديو وإثباتات الدفع (عند تفعيله).
يتلقى كلٌّ منهم فقط ما يلزم مهمته.`,
  },
  {
    heading: "مدة الاحتفاظ",
    body: `تُحفظ بيانات الحساب ما دام حسابك نشطًا. تُحفظ السجلات المالية (الطلبات والفواتير وعمليات الدفع) للمدة المطلوبة محاسبيًا ومعالجة النزاعات. يمكنك طلب حذف حسابك وبياناتك غير المالية عبر تذاكر الدعم.`,
  },
  {
    heading: "حقوقك",
    body: `يمكنك الاطلاع على طلباتك وفواتيرك في لوحتك في أي وقت، وتعديل اسمك الظاهر من إعدادات الحساب، وطلب الاطلاع على بياناتك أو حذفها عبر تذكرة دعم أو نموذج التواصل.`,
  },
];

export default function Privacy() {
  const { lang } = useLanguage();
  return (
    <LegalPage
      title={lang === "ar" ? "سياسة الخصوصية" : "Privacy Policy"}
      updated={
        lang === "ar" ? `آخر تحديث: ${UPDATED}` : `Last updated: ${UPDATED}`
      }
      sections={lang === "ar" ? AR : EN}
    />
  );
}

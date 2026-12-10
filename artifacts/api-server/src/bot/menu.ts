/**
 * Bot quick-action menu: persistent reply keyboard, label → real action map,
 * help text and setMyCommands payloads.
 *
 * Every entry performs real work: `web_app` buttons open an existing Mini App
 * screen, text buttons execute an existing admin command (no duplicated
 * business logic — commands go through runAdminCommand like typed commands).
 * Labels are language-neutral (emoji + short English) so one keyboard works
 * for both locales.
 */

export type QuickAction =
  | { kind: "web_app"; url: string }
  | { kind: "command"; name: string; arg: string }
  | { kind: "help" };

/** Persistent keyboard rows (2 columns, compact for mobile Telegram). */
export function quickKeyboard(miniAppUrl: string): Array<
  Array<{ text: string; web_app?: { url: string } }>
> {
  return [
    [
      { text: "📊 Admin panel", web_app: { url: miniAppUrl } },
      { text: "💳 Payments", web_app: { url: `${miniAppUrl}/finance` } },
    ],
    [
      { text: "📚 Courses", web_app: { url: `${miniAppUrl}/courses` } },
      { text: "🎫 Support", web_app: { url: `${miniAppUrl}/support` } },
    ],
    [{ text: "📅 Bookings" }, { text: "🗓 Schedule" }],
    [{ text: "📝 Content" }, { text: "ℹ️ Help" }],
  ];
}

/** Text pressed on the keyboard → the real action it triggers. */
export function quickActionFor(
  label: string,
  miniAppUrl: string,
): QuickAction | null {
  switch (label) {
    case "📊 Admin panel":
      return { kind: "web_app", url: miniAppUrl };
    case "💳 Payments":
      return { kind: "web_app", url: `${miniAppUrl}/finance` };
    case "📚 Courses":
      return { kind: "web_app", url: `${miniAppUrl}/courses` };
    case "🎫 Support":
      return { kind: "web_app", url: `${miniAppUrl}/support` };
    case "📅 Bookings":
      return { kind: "command", name: "bookings", arg: "" };
    case "🗓 Schedule":
      return { kind: "command", name: "schedule", arg: "" };
    case "📝 Content":
      return { kind: "command", name: "blog", arg: "list" };
    case "ℹ️ Help":
      return { kind: "help" };
    default:
      return null;
  }
}

export const HELP_TEXT = [
  "SAQR admin — quick actions:",
  "📊💳📚🎫 open the admin panel screens",
  "📅 Bookings · 🗓 Schedule · 📝 Content (articles)",
  "",
  "Commands: /start /help /schedule /bookings",
  "/cancel /complete /noshow /blog /project /testim /announce",
].join("\n");

/** setMyCommands payloads — English (default) and Arabic localizations. */
export function commandPayloads(): {
  english: Array<{ command: string; description: string }>;
  arabic: Array<{ command: string; description: string }>;
} {
  const english = [
    { command: "start", description: "Open the admin panel" },
    { command: "help", description: "List available commands" },
    { command: "schedule", description: "Upcoming sessions and bookings" },
    { command: "bookings", description: "Recent bookings and status" },
    { command: "cancel", description: "Cancel booking #id" },
    { command: "complete", description: "Complete booking #id" },
    { command: "noshow", description: "Mark booking #id as no-show" },
    { command: "blog", description: "Articles: list/new/pub/unpub" },
    { command: "project", description: "Projects: list/new/pub/unpub" },
    { command: "testim", description: "Testimonials: list/add/pub" },
    { command: "announce", description: "Publish or clear the banner" },
  ];
  const arabic = [
    { command: "start", description: "فتح لوحة التحكم" },
    { command: "help", description: "عرض الأوامر المتاحة" },
    { command: "schedule", description: "الجلسات والحجوزات القادمة" },
    { command: "bookings", description: "أحدث الحجوزات وحالتها" },
    { command: "cancel", description: "إلغاء حجز رقم id" },
    { command: "complete", description: "إكمال حجز رقم id" },
    { command: "noshow", description: "تسجيل تغيب لحجز رقم id" },
    { command: "blog", description: "المقالات: عرض/إنشاء/نشر" },
    { command: "project", description: "المشاريع: عرض/إنشاء/نشر" },
    { command: "testim", description: "آراء العملاء: عرض/إضافة/نشر" },
    { command: "announce", description: "نشر أو إلغاء الشريط الإعلاني" },
  ];
  return { english, arabic };
}

/** Menu-button payload: opens the Mini App directly from Telegram's menu. */
export function menuButtonPayload(miniAppUrl: string): {
  web_app: { url: string };
} {
  return { web_app: { url: miniAppUrl } };
}

import { Router, type IRouter } from "express";
import healthRouter from "./health";
import adminRouter from "./admin";
import adminCoursesRouter from "./admin-courses";
import adminUploadsRouter from "./admin-uploads";
import adminFinanceRouter from "./admin-finance";
import coursesRouter from "./courses";
import liveRouter from "./live";
import consultationsRouter from "./consultations";
import dashboardRouter from "./dashboard";
import supportRouter from "./support";
import playbackRouter from "./playback";
import authRouter from "./auth";
import checkoutRouter from "./checkout";
import webhookRouter from "./webhook";
import adminConsultationsRouter from "./admin-consultations";
import adminSupportRouter from "./admin-support";
import adminStudentsRouter from "./admin-students";
import adminContentRouter from "./admin-content";
import contentRouter from "./content";
import contactRouter from "./contact";

const router: IRouter = Router();

router.use(healthRouter);
// Student accounts (M5): register / verify / login / logout / password reset.
router.use("/auth", authRouter);
// Orders, XPay checkout sessions, manual payments, refunds (M5).
router.use("/checkout", checkoutRouter);
// XPay webhook — raw-body HMAC verification (mounted in app.ts before JSON).
router.use("/webhooks/xpay", webhookRouter);
// Public read API — published courses only (see routes/courses.ts).
router.use("/courses", coursesRouter);
// Live training (M6): programs, seats, free registration, session access.
router.use("/live", liveRouter);
// Consultations (M7): types, availability, booking, cancellation.
router.use("/consultations", consultationsRouter);
// Student dashboard (M8): courses + progress, invoices, files.
router.use("/dashboard", dashboardRouter);
// Support inbox (M8): tickets and replies.
router.use("/support", supportRouter);
// Website content (M9): blog, announcements, testimonials, projects.
router.use(contentRouter);
// Public contact form (M9) — validated + rate-limited, owner Telegram only.
router.use("/contact", contactRouter);
// Short-lived playback tokens + token-protected HLS assets (M4).
router.use("/playback", playbackRouter);
// Course management needs its own mount before the generic /admin auth router.
router.use("/admin/courses", adminCoursesRouter);
// Direct-to-R2 video upload sessions (M4).
router.use("/admin", adminUploadsRouter);
// Financial administration — owner-only (M5), mounted before the generic
// /admin auth router like the other feature routers.
router.use("/admin/finance", adminFinanceRouter);
// Consultation types, slots, bookings (M7) — before the generic /admin auth.
router.use("/admin/consultations", adminConsultationsRouter);
// Support inbox (M8) — answer/close student tickets.
router.use("/admin/support", adminSupportRouter);
// Students & enrollments roster (redesign) — read-only.
router.use("/admin/students", adminStudentsRouter);
// Content CMS REST (redesign) — same gates as the Telegram bot commands.
router.use("/admin/content", adminContentRouter);
router.use("/admin", adminRouter);

export default router;

import { Router, type IRouter } from "express";
import healthRouter from "./health";
import adminRouter from "./admin";
import adminCoursesRouter from "./admin-courses";
import adminUploadsRouter from "./admin-uploads";
import coursesRouter from "./courses";
import playbackRouter from "./playback";

const router: IRouter = Router();

router.use(healthRouter);
// Public read API — published courses only (see routes/courses.ts).
router.use("/courses", coursesRouter);
// Short-lived playback tokens + token-protected HLS assets (M4).
router.use("/playback", playbackRouter);
// Course management needs its own mount before the generic /admin auth router.
router.use("/admin/courses", adminCoursesRouter);
// Direct-to-R2 video upload sessions (M4).
router.use("/admin", adminUploadsRouter);
router.use("/admin", adminRouter);

export default router;

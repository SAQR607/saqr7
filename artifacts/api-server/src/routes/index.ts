import { Router, type IRouter } from "express";
import healthRouter from "./health";
import adminRouter from "./admin";
import adminCoursesRouter from "./admin-courses";
import coursesRouter from "./courses";

const router: IRouter = Router();

router.use(healthRouter);
// Public read API — published courses only (see routes/courses.ts).
router.use("/courses", coursesRouter);
// Course management needs its own mount before the generic /admin auth router.
router.use("/admin/courses", adminCoursesRouter);
router.use("/admin", adminRouter);

export default router;

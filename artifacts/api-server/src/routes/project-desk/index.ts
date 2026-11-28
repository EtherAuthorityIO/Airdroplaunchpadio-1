import { Router, type IRouter } from "express";
import adminRouter from "./admin";
import ownerRouter from "./owner";
import publicRouter from "./public";
import taskProgressRouter from "./task-progress";

const router: IRouter = Router();

router.use(ownerRouter);
router.use(adminRouter);
router.use(publicRouter);
router.use(taskProgressRouter);

export default router;

import { Router, type IRouter } from "express";
import adminRouter from "./admin";
import ownerRouter from "./owner";
import publicRouter from "./public";
import taskProgressRouter from "./task-progress";
import officialCampaignRouter from "./official-campaign";
import discoveryRouter from "./discovery";
import paymentsRouter from "./payments";

const router: IRouter = Router();

router.use(ownerRouter);
router.use(adminRouter);
router.use(publicRouter);
router.use(taskProgressRouter);
router.use(officialCampaignRouter);
router.use(discoveryRouter);
router.use(paymentsRouter);

export default router;

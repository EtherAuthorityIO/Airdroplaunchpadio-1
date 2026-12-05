import { Router, type IRouter } from "express";
import healthRouter from "./health";
import { createFoundationRouter } from "./foundation";
import type { ReadinessProbe } from "../lib/readiness";
import { documentationCss, renderApiDocumentation, type ApiDocument } from "../lib/api-documentation";
import authRouter from "./auth";
import signupOtpRouter from "./signup-otp";
import accountRouter from "./account";
import notificationsRouter from "./notifications";
import adminEmailRouter from "./admin-email";
import adminAnnouncementsRouter from "./admin-announcements";
import projectDeskRouter from "./project-desk";
import blockchainRouter from "./blockchain";
import referralsRouter from "./referrals";
import communityActivityRouter from "./community-activity";
import adminOperationsRouter from "./admin-operations";
import supportRouter from "./support";
import footerSettingsRouter from "./footer-settings";
import runningNewsRouter from "./running-news";
import airdropCalendarRouter from "./airdrop-calendar";

export function createRouter(probe: ReadinessProbe, document: ApiDocument): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(authRouter);
  router.use(signupOtpRouter);
  router.use(accountRouter);
  router.use(notificationsRouter);
  router.use(adminEmailRouter);
  router.use(adminAnnouncementsRouter);
  router.use(adminOperationsRouter);
  router.use(supportRouter);
  router.use(footerSettingsRouter);
  router.use(runningNewsRouter);
  router.use(airdropCalendarRouter);
  router.use(projectDeskRouter);
  router.use(blockchainRouter);
  router.use(referralsRouter);
  router.use(communityActivityRouter);
  router.use(createFoundationRouter(probe));
  router.get("/openapi.json", (_req, res) => { res.json(document); });
  router.get("/docs", (_req, res) => { res.type("html").send(renderApiDocumentation(document)); });
  router.get("/docs.css", (_req, res) => { res.type("css").send(documentationCss); });
  return router;
}

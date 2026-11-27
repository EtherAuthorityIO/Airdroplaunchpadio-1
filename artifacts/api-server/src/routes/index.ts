import { Router, type IRouter } from "express";
import healthRouter from "./health";
import { createFoundationRouter } from "./foundation";
import type { ReadinessProbe } from "../lib/readiness";
import { documentationCss, renderApiDocumentation, type ApiDocument } from "../lib/api-documentation";

export function createRouter(probe: ReadinessProbe, document: ApiDocument): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(createFoundationRouter(probe));
  router.get("/openapi.json", (_req, res) => { res.json(document); });
  router.get("/docs", (_req, res) => { res.type("html").send(renderApiDocumentation(document)); });
  router.get("/docs.css", (_req, res) => { res.type("css").send(documentationCss); });
  return router;
}

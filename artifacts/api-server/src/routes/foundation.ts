import { Router } from "express";
import { GetFoundationStatusResponse, GetLivenessResponse, GetReadinessResponse } from "@workspace/api-zod";
import type { ReadinessProbe } from "../lib/readiness";

export function createFoundationRouter(probe: ReadinessProbe) {
  const router = Router();
  router.get("/health/live", (_req, res) => {
    res.json(GetLivenessResponse.parse({ status: "ok" }));
  });
  router.get("/health/ready", async (_req, res): Promise<void> => {
    const result = GetReadinessResponse.parse(await probe());
    res.status(result.status === "ready" ? 200 : 503).json(result);
  });
  router.get("/foundation", async (_req, res): Promise<void> => {
    res.json(GetFoundationStatusResponse.parse(await probe()));
  });
  return router;
}

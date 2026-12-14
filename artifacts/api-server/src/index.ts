import { createApp } from "./app";
import { logger } from "./lib/logger";
import { readConfig } from "./lib/config";
import { createReadinessProbe } from "./lib/readiness";
import { pool } from "@workspace/db";
import type { ApiDocument } from "./lib/api-documentation";
import { startEmailWorker } from "./lib/email-worker";
import { startCampaignFundingMonitor } from "./lib/campaign-funding-worker";
import { startCommunityActivityDispatcher } from "./lib/community-activity-worker";
import { startBlogPublisher } from "./lib/blog-service";
import { startBrowserPushWorker } from "./lib/browser-push-worker";
import { startSafetyReportStorageCleanup } from "./lib/safety-report-storage";
import { startOfficialInformationStorageCleanup } from "./routes/official-information";
import { startCommunityVotingFinalizer } from "./lib/community-voting-finalizer";

declare const __OPENAPI_DOCUMENT__: ApiDocument;

const config = readConfig(process.env);
let draining = false;
const app = createApp({
  config,
  probe: createReadinessProbe(config.environment, () => draining),
  openApiDocument: __OPENAPI_DOCUMENT__,
});

const server = app.listen(config.port, "0.0.0.0", (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port: config.port, environment: config.environment }, "Server listening");
});
const stopEmailWorker = startEmailWorker();
const stopCampaignFundingMonitor = startCampaignFundingMonitor();
const stopCommunityActivityDispatcher = startCommunityActivityDispatcher();
const stopBlogPublisher = startBlogPublisher();
const stopBrowserPushWorker = startBrowserPushWorker();
const stopSafetyReportStorageCleanup = startSafetyReportStorageCleanup();
const stopOfficialInformationStorageCleanup = startOfficialInformationStorageCleanup();
const stopCommunityVotingFinalizer = startCommunityVotingFinalizer();

server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

async function shutdown(signal: string): Promise<void> {
  if (draining) return;
  draining = true;
  logger.info({ signal }, "Draining requests");
  const timer = setTimeout(() => process.exit(1), config.shutdownTimeoutMs);
  timer.unref();
  server.close(async () => {
    stopEmailWorker();
    stopCampaignFundingMonitor();
    stopCommunityActivityDispatcher();
    stopBlogPublisher();
    stopBrowserPushWorker();
    stopSafetyReportStorageCleanup();
    stopOfficialInformationStorageCleanup();
    stopCommunityVotingFinalizer();
    await pool.end();
    clearTimeout(timer);
    logger.info("Shutdown complete");
  });
  server.closeIdleConnections();
}

process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
process.on("SIGINT", () => { void shutdown("SIGINT"); });

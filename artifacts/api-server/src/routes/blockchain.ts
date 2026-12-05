import { Router, type IRouter } from "express";
import { GetBlockchainNetworksResponse } from "@workspace/api-zod";
import { db, platformSettings } from "@workspace/db";
import { BLOCKCHAIN_NETWORKS } from "../lib/blockchain";

const router: IRouter = Router();

router.get("/blockchain/networks", async (_req, res): Promise<void> => {
  const [settings] = await db.select({ additionalNetworks: platformSettings.additionalNetworks })
    .from(platformSettings)
    .limit(1);
  const additional = (settings?.additionalNetworks ?? []).map((network) => ({
    ...network,
    integrationStatus: "configuration_required" as const,
  }));
  res.json(GetBlockchainNetworksResponse.parse({ items: [...BLOCKCHAIN_NETWORKS, ...additional] }));
});

export default router;

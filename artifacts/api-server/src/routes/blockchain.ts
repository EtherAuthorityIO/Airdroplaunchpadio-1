import { Router, type IRouter } from "express";
import { GetBlockchainNetworksResponse } from "@workspace/api-zod";
import { BLOCKCHAIN_NETWORKS } from "../lib/blockchain";

const router: IRouter = Router();

router.get("/blockchain/networks", (_req, res): void => {
  res.json(GetBlockchainNetworksResponse.parse({ items: BLOCKCHAIN_NETWORKS }));
});

export default router;

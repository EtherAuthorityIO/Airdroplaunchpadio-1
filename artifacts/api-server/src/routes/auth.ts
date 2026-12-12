import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import {
  CheckPanelAccessBody,
  CheckPanelAccessResponse,
} from "@workspace/api-zod";
import { panelAccessForUser } from "../lib/panel-access";
import { syncRegisteredAccount } from "../lib/registered-account";

const router: IRouter = Router();

router.post("/auth/panel-access", async (req, res): Promise<void> => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({
      error: {
        code: "AUTHENTICATION_REQUIRED",
        message: "Sign in before opening a panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const parsed = CheckPanelAccessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "INVALID_PANEL",
        message: "Choose a valid panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const synced = await syncRegisteredAccount(
    userId,
    parsed.data.referralCode,
    parsed.data.countryCode,
    parsed.data.referralSource,
  );
  const appUser = synced.account;

  if (appUser.status !== "active" || !panelAccessForUser(appUser, parsed.data.panel)) {
    res.status(403).json({
      error: {
        code: "PANEL_ACCESS_DENIED",
        message: "This account does not have access to the selected panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  res.json(CheckPanelAccessResponse.parse({
    panel: parsed.data.panel,
    role: appUser.role,
    status: appUser.status,
    allowed: true,
    referralAttribution: synced.referralAttribution,
  }));
});

export default router;

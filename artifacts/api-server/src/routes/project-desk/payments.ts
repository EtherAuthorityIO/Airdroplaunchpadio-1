import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import {
  CreateAdminProjectPaymentMethodBody,
  CreateAdminProjectPaymentMethodResponse,
  GetAdminProjectPricingResponse,
  GetProjectPricingCatalogResponse,
  ListAdminProjectPaymentsResponse,
  ListMyProjectPaymentsParams,
  ListMyProjectPaymentsResponse,
  SetAdminProjectPlanPaymentAmountBody,
  SetAdminProjectPlanPaymentAmountParams,
  SetAdminProjectPlanPaymentAmountResponse,
  SubmitProjectPaymentBody,
  SubmitProjectPaymentParams,
  SubmitProjectPaymentResponse,
  UpdateAdminProjectPaymentMethodBody,
  UpdateAdminProjectPaymentMethodParams,
  UpdateAdminProjectPaymentMethodResponse,
  UpdateAdminProjectPricingPlanBody,
  UpdateAdminProjectPricingPlanParams,
  UpdateAdminProjectPricingPlanResponse,
  VerifyAdminProjectPaymentBody,
  VerifyAdminProjectPaymentParams,
  VerifyAdminProjectPaymentResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  emailSettings,
  inAppNotifications,
  projectPaymentAuditEvents,
  projectPaymentMethods,
  projectPayments,
  projectPlanPaymentAmounts,
  projectPricingPlans,
  projects,
} from "@workspace/db";
import { requireAccount, requireAdmin } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import { getBlockchainNetwork } from "../../lib/blockchain";
import { getPublicRpcNetworkConfig } from "../../lib/campaign-gas-estimate";
import { readDiscoverySettings } from "../../lib/discovery";
import { isValidWalletAddress } from "../../lib/wallet-address";
import { verifyEvmProjectPayment } from "../../lib/project-payment-verification";
import { createProjectAssetReadUrl, verifyProjectAssetPdf } from "../../lib/project-asset-storage";
import { projectAssetPath } from "../../lib/project-desk";
import { sendApplicationEmail } from "../../lib/email-delivery";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

function parseNetworkDescriptor(networkId: string, additionalNetworks: Awaited<ReturnType<typeof readDiscoverySettings>>["additionalNetworks"]) {
  const builtin = getBlockchainNetwork(networkId);
  if (builtin) return { id: builtin.id, family: builtin.family, addressFormat: builtin.addressFormat };
  const custom = additionalNetworks.find((entry) => entry.id.toLowerCase() === networkId.toLowerCase());
  return custom ? { id: custom.id, family: custom.family, addressFormat: custom.addressFormat } : undefined;
}

function validReceivingAddress(networkId: string, family: string, addressFormat: string, address: string): boolean {
  if (getBlockchainNetwork(networkId)) return isValidWalletAddress(networkId, address);
  if (addressFormat === "evm_hex" || family === "evm") return /^0x[a-fA-F0-9]{40}$/.test(address);
  if (addressFormat === "solana_base58") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
  if (addressFormat === "tron_base58") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
  if (addressFormat === "stellar_strkey") return /^G[A-Z2-7]{55}$/.test(address);
  if (addressFormat === "near_account") return address.length <= 64 && (/^[a-f0-9]{64}$/.test(address) || /^[a-z0-9]+(?:[-._][a-z0-9]+)*$/.test(address));
  if (addressFormat === "bitcoin_script") return /^(?:bc1[acdefghjklmnpqrstuvwxyz023456789]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i.test(address);
  return address.length >= 4 && address.length <= 256 && !/\s/.test(address);
}

function normalizedPositiveDecimal(value: string, maxScale: number, maxWholeDigits = 78 - maxScale): string | null {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  if (
    normalizedWhole.length > maxWholeDigits
    || fraction.length > maxScale
    || !/[1-9]/.test(`${normalizedWhole}${fraction}`)
  ) return null;
  return `${normalizedWhole}${fraction ? `.${fraction.replace(/0+$/, "")}` : ""}`.replace(/\.$/, "");
}

function projectPaymentRecord(row: { payment: typeof projectPayments.$inferSelect }) {
  return {
    id: row.payment.id,
    receiptNumber: row.payment.receiptNumber,
    projectId: row.payment.projectId,
    planNumber: row.payment.planNumber,
    planName: row.payment.planNameSnapshot,
    usdAmount: row.payment.usdAmount,
    paymentMethodId: row.payment.paymentMethodId,
    paymentMethodLabel: row.payment.paymentMethodLabelSnapshot,
    networkId: row.payment.networkId,
    currencySymbol: row.payment.currencySymbol,
    tokenAmount: normalizedPositiveDecimal(row.payment.tokenAmount, 36) ?? row.payment.tokenAmount,
    receivingAddress: row.payment.receivingAddress,
    transactionHash: row.payment.transactionHash,
    proofObjectPath: row.payment.proofObjectPath,
    status: row.payment.status as "submitted" | "confirmed" | "rejected" | "manual_review",
    verificationType: row.payment.verificationType as "chain" | "manual" | null,
    verificationReason: row.payment.verificationReason,
    submittedAt: row.payment.submittedAt,
    verifiedAt: row.payment.verifiedAt,
  };
}

async function paymentRow(paymentId: string) {
  const [row] = await db.select({
    payment: projectPayments,
    planName: projectPricingPlans.name,
    paymentMethodLabel: projectPaymentMethods.label,
  }).from(projectPayments)
    .innerJoin(projectPricingPlans, eq(projectPayments.planNumber, projectPricingPlans.planNumber))
    .innerJoin(projectPaymentMethods, eq(projectPayments.paymentMethodId, projectPaymentMethods.id))
    .where(eq(projectPayments.id, paymentId))
    .limit(1);
  return row;
}

async function notifyPaymentOwner(payment: typeof projectPayments.$inferSelect, subject: string, message: string) {
  await db.insert(inAppNotifications).values({
    clerkUserId: payment.ownerUserId,
    subject,
    body: message,
    kind: "service",
  });
  const [user] = await db.select({ email: appUsers.email }).from(appUsers)
    .where(eq(appUsers.clerkUserId, payment.ownerUserId)).limit(1);
  const [settings] = await db.select({
    senderName: emailSettings.senderName,
    senderEmail: emailSettings.senderEmail,
    replyToEmail: emailSettings.replyToEmail,
  }).from(emailSettings).where(eq(emailSettings.id, "primary")).limit(1);
  if (!user?.email) return;
  try {
    await sendApplicationEmail(settings, {
      email: user.email,
      subject,
      text: message,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px"><h2>Airdrop Launchpad</h2><p>${message.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!)}</p></div>`,
    });
  } catch {
    // In-app notification remains authoritative; SMTP acceptance is not inbox delivery.
  }
}

router.get("/project-desk/pricing", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved Project Desk access is required.");
  const [plans, methods, amounts] = await Promise.all([
    db.select().from(projectPricingPlans).where(eq(projectPricingPlans.isActive, true)).orderBy(asc(projectPricingPlans.displayOrder)),
    db.select().from(projectPaymentMethods).where(eq(projectPaymentMethods.isActive, true)).orderBy(asc(projectPaymentMethods.createdAt)),
    db.select().from(projectPlanPaymentAmounts),
  ]);
  const methodsById = new Map(methods.map((method) => [method.id, method]));
  const amountsByPlan = new Map<number, typeof amounts>();
  for (const amount of amounts) {
    if (!methodsById.has(amount.paymentMethodId)) continue;
    amountsByPlan.set(amount.planNumber, [...(amountsByPlan.get(amount.planNumber) ?? []), amount]);
  }
  const response = {
    plans: plans.flatMap((plan) => {
      if (plan.priceUsd === null) return [];
      const paymentMethodsForPlan = (amountsByPlan.get(plan.planNumber) ?? []).flatMap((amount) => {
        const method = methodsById.get(amount.paymentMethodId);
        return method ? [{
          method: {
            id: method.id,
            label: method.label,
            networkId: method.networkId,
            currencySymbol: method.currencySymbol,
            assetType: method.assetType as "native" | "token",
            tokenContractAddress: method.tokenContractAddress,
            tokenDecimals: method.tokenDecimals,
            receivingAddress: method.receivingAddress,
            instructions: method.instructions,
            isActive: method.isActive,
            createdAt: method.createdAt,
            updatedAt: method.updatedAt,
          },
          tokenAmount: normalizedPositiveDecimal(amount.tokenAmount, 36) ?? amount.tokenAmount,
        }] : [];
      });
      return paymentMethodsForPlan.length ? [{
        planNumber: plan.planNumber,
        name: plan.name,
        description: plan.description,
        priceUsd: plan.priceUsd,
        displayOrder: plan.displayOrder,
        paymentMethods: paymentMethodsForPlan,
      }] : [];
    }),
  };
  res.json(GetProjectPricingCatalogResponse.parse(response));
});

router.get("/project-desk/projects/:projectId/payments", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved Project Desk access is required.");
  const params = ListMyProjectPaymentsParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(
    eq(projects.id, params.data.projectId),
    eq(projects.ownerUserId, account.clerkUserId),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const rows = await db.select({
    payment: projectPayments,
    planName: projectPricingPlans.name,
    paymentMethodLabel: projectPaymentMethods.label,
  }).from(projectPayments)
    .innerJoin(projectPricingPlans, eq(projectPayments.planNumber, projectPricingPlans.planNumber))
    .innerJoin(projectPaymentMethods, eq(projectPayments.paymentMethodId, projectPaymentMethods.id))
    .where(eq(projectPayments.projectId, project.id))
    .orderBy(desc(projectPayments.submittedAt));
  res.json(ListMyProjectPaymentsResponse.parse({ items: rows.map(projectPaymentRecord) }));
});

router.post("/project-desk/projects/:projectId/payments", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved Project Desk access is required.");
  const params = SubmitProjectPaymentParams.safeParse(req.params);
  const parsed = SubmitProjectPaymentBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PAYMENT", "Check the selected plan, payment method, transaction hash and optional proof.");
  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    eq(projects.ownerUserId, account.clerkUserId),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (project.paymentExempt) throw new HttpError(409, "PROJECT_PAYMENT_NOT_REQUIRED", "This existing project is exempt from the new listing payment requirement.");
  if (project.status !== "draft" && project.status !== "changes_requested") {
    throw new HttpError(409, "PROJECT_PAYMENT_NOT_AVAILABLE", "A listing payment can only be submitted for a draft or returned project.");
  }
  const [existingPayment] = await db.select().from(projectPayments).where(and(
    eq(projectPayments.projectId, project.id),
    inArray(projectPayments.status, ["submitted", "manual_review", "confirmed"]),
  )).limit(1);
  if (existingPayment) throw new HttpError(409, "PROJECT_PAYMENT_ALREADY_EXISTS", "A payment is already recorded for this project.");
  const [plan] = await db.select().from(projectPricingPlans).where(and(
    eq(projectPricingPlans.planNumber, parsed.data.planNumber),
    eq(projectPricingPlans.isActive, true),
  )).limit(1);
  const [method] = await db.select().from(projectPaymentMethods).where(and(
    eq(projectPaymentMethods.id, parsed.data.paymentMethodId),
    eq(projectPaymentMethods.isActive, true),
  )).limit(1);
  if (!plan || plan.priceUsd === null || !method) {
    throw new HttpError(409, "PROJECT_PRICING_UNAVAILABLE", "The selected pricing plan or payment method is no longer available.");
  }
  const [amount] = await db.select().from(projectPlanPaymentAmounts).where(and(
    eq(projectPlanPaymentAmounts.planNumber, plan.planNumber),
    eq(projectPlanPaymentAmounts.paymentMethodId, method.id),
  )).limit(1);
  if (!amount) throw new HttpError(409, "PROJECT_PAYMENT_AMOUNT_UNAVAILABLE", "Admin has not configured a token amount for this plan and payment method.");
  const settings = await readDiscoverySettings();
  const network = parseNetworkDescriptor(method.networkId, settings.additionalNetworks);
  if (!network || !validReceivingAddress(method.networkId, network.family, network.addressFormat, method.receivingAddress)) {
    throw new HttpError(409, "PROJECT_PAYMENT_METHOD_INVALID", "The configured payment method is not valid for its selected network.");
  }
  if (method.assetType === "token" && network.family === "evm" && !/^0x[a-fA-F0-9]{40}$/.test(method.tokenContractAddress ?? "")) {
    throw new HttpError(409, "PROJECT_PAYMENT_METHOD_INVALID", "The configured token contract address is invalid.");
  }
  if (!/^[^\u0000-\u001f\u007f]{1,256}$/.test(parsed.data.transactionHash.trim())) {
    throw new HttpError(400, "INVALID_TRANSACTION_HASH", "Enter a transaction hash without control characters.");
  }
  if (parsed.data.proofObjectPath !== null) {
    if (!parsed.data.proofSize || !projectAssetPath(project.id, parsed.data.proofObjectPath)) {
      throw new HttpError(400, "INVALID_PROJECT_PAYMENT_PROOF", "The optional payment proof must be uploaded to this project's private storage.");
    }
    await verifyProjectAssetPdf(parsed.data.proofObjectPath, project.id, parsed.data.proofSize);
  } else if (parsed.data.proofSize !== null) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_PROOF", "A proof size requires an uploaded proof file.");
  }

  let verification = await verifyEvmProjectPayment(
    {
      networkId: method.networkId,
      assetType: method.assetType as "native" | "token",
      tokenContractAddress: method.tokenContractAddress,
      tokenDecimals: method.tokenDecimals,
      receivingAddress: method.receivingAddress,
    },
    parsed.data.transactionHash.trim(),
    amount.tokenAmount,
  );
  const hasLiveVerifier = network.family === "evm" && Boolean(getPublicRpcNetworkConfig(method.networkId));
  if (hasLiveVerifier && verification.status === "manual_review") {
    verification = { status: "submitted", reason: "Live transaction verification is not available right now.", details: { networkId: method.networkId, verificationUnavailable: true } };
  }
  const status = verification.status;
  const receiptNumber = `ALP-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
  let inserted: typeof projectPayments.$inferSelect | undefined;
  try {
    inserted = await db.transaction(async (tx) => {
      const [payment] = await tx.insert(projectPayments).values({
        receiptNumber,
        projectId: project.id,
        ownerUserId: account.clerkUserId,
        planNumber: plan.planNumber,
        planNameSnapshot: plan.name,
        paymentMethodId: method.id,
        paymentMethodLabelSnapshot: method.label,
        usdAmount: plan.priceUsd!,
        tokenAmount: amount.tokenAmount,
        networkId: method.networkId,
        currencySymbol: method.currencySymbol,
        assetType: method.assetType,
        tokenContractAddress: method.tokenContractAddress,
        tokenDecimals: method.tokenDecimals,
        receivingAddress: method.receivingAddress,
        transactionHash: parsed.data.transactionHash.trim(),
        normalizedTransactionHash: network.family === "evm"
          ? parsed.data.transactionHash.trim().toLowerCase()
          : parsed.data.transactionHash.trim(),
        proofObjectPath: parsed.data.proofObjectPath,
        status,
        verificationType: status === "confirmed" || status === "rejected" ? "chain" : null,
        verificationDetails: verification.details,
        verificationReason: "reason" in verification ? verification.reason : null,
        verifiedAt: status === "confirmed" || status === "rejected" ? new Date() : null,
        verifiedBy: null,
      }).returning();
      if (!payment) throw new Error("Payment insert failed.");
      await tx.insert(projectPaymentAuditEvents).values({
        paymentId: payment.id,
        actorUserId: account.clerkUserId,
        action: status === "confirmed" ? "chain_verified"
          : status === "rejected" ? "payment_rejected"
            : status === "manual_review" ? "payment_submitted"
              : verification.details.verificationUnavailable === true ? "verification_unavailable" : "payment_submitted",
        details: verification.details,
      });
      return payment;
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      throw new HttpError(409, "PROJECT_PAYMENT_TRANSACTION_DUPLICATE", "This transaction hash has already been submitted.");
    }
    throw error;
  }
  if (!inserted) throw new HttpError(500, "PROJECT_PAYMENT_NOT_SAVED", "The payment could not be saved.");
  if (inserted.status === "confirmed") {
    await notifyPaymentOwner(inserted, "Project listing payment confirmed", `Payment ${receiptNumber} was confirmed on-chain. Submit the project listing for Admin review.`);
  } else if (inserted.status === "rejected") {
    await notifyPaymentOwner(inserted, "Project listing payment needs attention", "The submitted transaction did not match the configured network, receiving wallet, token or amount. Review the payment details before resubmitting.");
  }
  const row = await paymentRow(inserted.id);
  res.status(201).json(SubmitProjectPaymentResponse.parse(row && projectPaymentRecord(row)));
});

router.get("/admin/project-desk/pricing", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [plans, methods, amounts] = await Promise.all([
    db.select().from(projectPricingPlans).orderBy(asc(projectPricingPlans.planNumber)),
    db.select().from(projectPaymentMethods).orderBy(asc(projectPaymentMethods.createdAt)),
    db.select().from(projectPlanPaymentAmounts).orderBy(asc(projectPlanPaymentAmounts.planNumber)),
  ]);
  res.json(GetAdminProjectPricingResponse.parse({
    plans,
    paymentMethods: methods,
    amounts: amounts.map((amount) => ({
      ...amount,
      tokenAmount: normalizedPositiveDecimal(amount.tokenAmount, 36) ?? amount.tokenAmount,
    })),
  }));
});

router.put("/admin/project-desk/pricing/plans/:planNumber", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateAdminProjectPricingPlanParams.safeParse(req.params);
  const parsed = UpdateAdminProjectPricingPlanBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_PRICING_PLAN_NOT_FOUND", "Pricing plan not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PRICING_PLAN", "Provide a valid plan name, price, status and display order.");
  const price = parsed.data.priceUsd === null ? null : normalizedPositiveDecimal(parsed.data.priceUsd, 2, 10);
  if (parsed.data.isActive && !price) throw new HttpError(400, "PROJECT_PRICING_PLAN_PRICE_REQUIRED", "An active plan must have a positive USD price.");
  if (parsed.data.isActive) {
    const configured = await db.select({ methodId: projectPlanPaymentAmounts.paymentMethodId }).from(projectPlanPaymentAmounts)
      .innerJoin(projectPaymentMethods, eq(projectPlanPaymentAmounts.paymentMethodId, projectPaymentMethods.id))
      .where(and(eq(projectPlanPaymentAmounts.planNumber, params.data.planNumber), eq(projectPaymentMethods.isActive, true))).limit(1);
    if (!configured.length) throw new HttpError(409, "PROJECT_PRICING_PLAN_METHOD_REQUIRED", "Configure at least one active payment method and exact token amount before activating this plan.");
  }
  const [plan] = await db.update(projectPricingPlans).set({
    name: parsed.data.name.trim(),
    description: parsed.data.description?.trim() || null,
    priceUsd: price,
    isActive: parsed.data.isActive,
    displayOrder: parsed.data.displayOrder,
    updatedBy: admin.clerkUserId,
    updatedAt: new Date(),
  }).where(eq(projectPricingPlans.planNumber, params.data.planNumber)).returning();
  if (!plan) throw new HttpError(404, "PROJECT_PRICING_PLAN_NOT_FOUND", "Pricing plan not found.");
  res.json(UpdateAdminProjectPricingPlanResponse.parse(plan));
});

function validatePaymentMethodInput(
  input: z.infer<typeof CreateAdminProjectPaymentMethodBody>,
  additionalNetworks: Awaited<ReturnType<typeof readDiscoverySettings>>["additionalNetworks"],
) {
  const network = parseNetworkDescriptor(input.networkId, additionalNetworks);
  if (!network || !validReceivingAddress(input.networkId, network.family, network.addressFormat, input.receivingAddress)) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_NETWORK_OR_ADDRESS", "Choose a supported network and a valid receiving address for it.");
  }
  if (input.assetType === "native" && input.tokenContractAddress !== null) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_TOKEN", "Native payments do not use a token contract address.");
  }
  if (input.assetType === "token" && !input.tokenContractAddress?.trim()) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_TOKEN", "Token payments require a token contract address.");
  }
  if (input.assetType === "token" && network.family === "evm" && !/^0x[a-fA-F0-9]{40}$/.test(input.tokenContractAddress ?? "")) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_TOKEN", "Enter a valid EVM token contract address.");
  }
  if (input.assetType === "native" && network.family === "evm" && input.tokenDecimals !== 18) {
    throw new HttpError(400, "INVALID_PROJECT_PAYMENT_DECIMALS", "Native EVM assets use 18 decimal places.");
  }
}

function toMethodInput(input: z.infer<typeof CreateAdminProjectPaymentMethodBody>) {
  return {
    label: input.label.trim(),
    networkId: input.networkId.trim(),
    currencySymbol: input.currencySymbol.trim().toUpperCase(),
    assetType: input.assetType,
    tokenContractAddress: input.assetType === "token" ? input.tokenContractAddress?.trim() ?? null : null,
    tokenDecimals: input.tokenDecimals,
    receivingAddress: input.receivingAddress.trim(),
    instructions: input.instructions?.trim() || null,
    isActive: input.isActive,
  };
}

router.post("/admin/project-desk/payment-methods", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = CreateAdminProjectPaymentMethodBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PAYMENT_METHOD", "Complete all required payment method fields.");
  const settings = await readDiscoverySettings();
  validatePaymentMethodInput(parsed.data, settings.additionalNetworks);
  const [method] = await db.insert(projectPaymentMethods).values({
    ...toMethodInput(parsed.data),
    updatedBy: admin.clerkUserId,
  }).returning();
  res.status(201).json(CreateAdminProjectPaymentMethodResponse.parse(method));
});

router.patch("/admin/project-desk/payment-methods/:methodId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateAdminProjectPaymentMethodParams.safeParse(req.params);
  const parsed = UpdateAdminProjectPaymentMethodBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_PAYMENT_METHOD_NOT_FOUND", "Payment method not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PAYMENT_METHOD", "Complete all required payment method fields.");
  const settings = await readDiscoverySettings();
  validatePaymentMethodInput(parsed.data, settings.additionalNetworks);
  const [method] = await db.update(projectPaymentMethods).set({
    ...toMethodInput(parsed.data),
    updatedBy: admin.clerkUserId,
    updatedAt: new Date(),
  }).where(eq(projectPaymentMethods.id, params.data.methodId)).returning();
  if (!method) throw new HttpError(404, "PROJECT_PAYMENT_METHOD_NOT_FOUND", "Payment method not found.");
  res.json(UpdateAdminProjectPaymentMethodResponse.parse(method));
});

router.put("/admin/project-desk/pricing/plans/:planNumber/methods/:methodId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = SetAdminProjectPlanPaymentAmountParams.safeParse(req.params);
  const parsed = SetAdminProjectPlanPaymentAmountBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_PRICING_PLAN_NOT_FOUND", "Pricing plan or payment method not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PLAN_PAYMENT_AMOUNT", "Enter a positive token amount with valid decimal precision.");
  const tokenAmount = normalizedPositiveDecimal(parsed.data.tokenAmount, 36, 42);
  if (!tokenAmount) throw new HttpError(400, "INVALID_PROJECT_PLAN_PAYMENT_AMOUNT", "Enter a positive token amount with valid decimal precision.");
  const [plan] = await db.select().from(projectPricingPlans).where(eq(projectPricingPlans.planNumber, params.data.planNumber)).limit(1);
  const [method] = await db.select().from(projectPaymentMethods).where(eq(projectPaymentMethods.id, params.data.methodId)).limit(1);
  if (!plan || !method) throw new HttpError(404, "PROJECT_PRICING_PLAN_NOT_FOUND", "Pricing plan or payment method not found.");
  const [amount] = await db.insert(projectPlanPaymentAmounts).values({
    planNumber: plan.planNumber,
    paymentMethodId: method.id,
    tokenAmount,
    updatedBy: admin.clerkUserId,
  }).onConflictDoUpdate({
    target: [projectPlanPaymentAmounts.planNumber, projectPlanPaymentAmounts.paymentMethodId],
    set: { tokenAmount, updatedBy: admin.clerkUserId, updatedAt: new Date() },
  }).returning();
  res.json(SetAdminProjectPlanPaymentAmountResponse.parse(amount));
});

router.get("/admin/project-desk/payments", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const rows = await db.select({
    payment: projectPayments,
    planName: projectPricingPlans.name,
    paymentMethodLabel: projectPaymentMethods.label,
    projectName: projects.name,
    ownerEmail: appUsers.email,
  }).from(projectPayments)
    .innerJoin(projectPricingPlans, eq(projectPayments.planNumber, projectPricingPlans.planNumber))
    .innerJoin(projectPaymentMethods, eq(projectPayments.paymentMethodId, projectPaymentMethods.id))
    .innerJoin(projects, eq(projectPayments.projectId, projects.id))
    .leftJoin(appUsers, eq(projectPayments.ownerUserId, appUsers.clerkUserId))
    .orderBy(desc(projectPayments.submittedAt))
    .limit(500);
  res.json(ListAdminProjectPaymentsResponse.parse({
    items: rows.map((row) => ({ ...projectPaymentRecord(row), ownerEmail: row.ownerEmail, projectName: row.projectName })),
  }));
});

router.get("/admin/project-desk/payments/:paymentId/proof-url", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const params = VerifyAdminProjectPaymentParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_PAYMENT_NOT_FOUND", "Payment not found.");
  const [payment] = await db.select().from(projectPayments).where(eq(projectPayments.id, params.data.paymentId)).limit(1);
  if (!payment) throw new HttpError(404, "PROJECT_PAYMENT_NOT_FOUND", "Payment not found.");
  if (!payment.proofObjectPath) throw new HttpError(404, "PROJECT_PAYMENT_PROOF_NOT_FOUND", "No payment proof was uploaded.");
  res.json({ url: await createProjectAssetReadUrl(payment.proofObjectPath, payment.projectId) });
});

router.post("/admin/project-desk/payments/:paymentId/verify", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = VerifyAdminProjectPaymentParams.safeParse(req.params);
  const parsed = VerifyAdminProjectPaymentBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_PAYMENT_NOT_FOUND", "Payment not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_PAYMENT_DECISION", "Choose a valid payment decision.");
  const [row] = await db.select({ payment: projectPayments })
    .from(projectPayments)
    .where(eq(projectPayments.id, params.data.paymentId)).limit(1);
  if (!row) throw new HttpError(404, "PROJECT_PAYMENT_NOT_FOUND", "Payment not found.");
  if (row.payment.status === "confirmed" || row.payment.status === "rejected") {
    throw new HttpError(409, "PROJECT_PAYMENT_ALREADY_RESOLVED", "This payment has already been verified.");
  }
  const network = getBlockchainNetwork(row.payment.networkId);
  const hasLiveVerifier = network?.family === "evm" && Boolean(getPublicRpcNetworkConfig(row.payment.networkId));
  let status: "confirmed" | "rejected" | "submitted" = parsed.data.decision === "reject" ? "rejected" : "confirmed";
  let verificationType: "chain" | "manual" = parsed.data.decision === "reject" || !hasLiveVerifier ? "manual" : "chain";
  let details: Record<string, string | number | boolean | null> = {};
  let reason = parsed.data.reason?.trim() || null;
  if (parsed.data.decision === "reject" && !reason) throw new HttpError(400, "PAYMENT_REJECTION_REASON_REQUIRED", "Add a reason when rejecting a payment.");
  if (parsed.data.decision === "confirm" && hasLiveVerifier) {
    const result = await verifyEvmProjectPayment({
      networkId: row.payment.networkId,
      assetType: row.payment.assetType as "native" | "token",
      tokenContractAddress: row.payment.tokenContractAddress,
      tokenDecimals: row.payment.tokenDecimals,
      receivingAddress: row.payment.receivingAddress,
    }, row.payment.transactionHash, row.payment.tokenAmount);
    details = result.details;
    if (result.status !== "confirmed") {
      if (result.status === "rejected") {
        status = "rejected";
        reason = result.reason;
      } else {
        throw new HttpError(409, "PROJECT_PAYMENT_NOT_YET_VERIFIED", result.reason);
      }
    } else {
      reason = null;
    }
  } else if (parsed.data.decision === "confirm") {
    if (!reason) throw new HttpError(400, "MANUAL_PAYMENT_REASON_REQUIRED", "Add the audit note supporting this manual payment verification.");
    details = { networkId: row.payment.networkId, manualEvidence: true };
  } else {
    details = { networkId: row.payment.networkId, adminRejected: true };
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [payment] = await tx.update(projectPayments).set({
      status,
      verificationType,
      verificationDetails: details,
      verificationReason: reason,
      verifiedBy: admin.clerkUserId,
      verifiedAt: now,
    }).where(and(
      eq(projectPayments.id, row.payment.id),
      inArray(projectPayments.status, ["submitted", "manual_review"]),
    )).returning();
    if (!payment) return null;
    await tx.insert(projectPaymentAuditEvents).values({
      paymentId: payment.id,
      actorUserId: admin.clerkUserId,
      action: status === "confirmed" ? (verificationType === "chain" ? "chain_verified" : "manual_verified") : "payment_rejected",
      details: { ...details, ...(reason ? { reason } : {}) },
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: status === "confirmed" ? "project_payment_confirmed" : "project_payment_rejected",
      targetId: payment.id,
    });
    return payment;
  });
  if (!updated) throw new HttpError(409, "PROJECT_PAYMENT_ALREADY_RESOLVED", "This payment changed while you were reviewing it.");
  const message = status === "confirmed"
    ? `Payment ${updated.receiptNumber} was confirmed. Submit the project listing for Admin review.`
    : `Payment ${updated.receiptNumber} was rejected. ${reason ?? "Review the payment details and submit a new transaction."}`;
  await notifyPaymentOwner(updated, status === "confirmed" ? "Project listing payment confirmed" : "Project listing payment needs attention", message);
  const latestRow = await paymentRow(updated.id);
  res.json(VerifyAdminProjectPaymentResponse.parse(latestRow && projectPaymentRecord(latestRow)));
});

export default router;

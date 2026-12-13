import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { eq, inArray } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  db,
  inAppNotifications,
  pool,
  projectPaymentAuditEvents,
  projectPaymentMethods,
  projectPayments,
  projectPlanPaymentAmounts,
  projectPricingPlans,
  projects,
} from "@workspace/db";
import paymentsRouter from "../src/routes/project-desk/payments";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

function authForTests(): RequestHandler {
  return (req, _res, next) => {
    const userId = req.get("x-test-user-id") || null;
    const authHandler = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    ) as ExpressRequestWithAuth["auth"];
    (req as ExpressRequestWithAuth).auth = authHandler;
    next();
  };
}

test("listing payment catalog is protected, exact amounts persist, and submitted transactions are never marked confirmed", async (t) => {
  const ownerId = `payment_owner_${randomUUID()}`;
  const adminId = `payment_admin_${randomUUID()}`;
  const projectId = randomUUID();
  const manualProjectId = randomUUID();
  const caseSensitiveHashProjectId = randomUUID();
  const methodId = randomUUID();
  const manualMethodId = randomUUID();
  const planNumber = 6;
  const transactionHash = `0x${"b".repeat(64)}`;
  const recipient = "0x1111111111111111111111111111111111111111";
  const manualRecipient = "11111111111111111111111111111111";
  const [originalPlan] = await db.select().from(projectPricingPlans).where(eq(projectPricingPlans.planNumber, planNumber)).limit(1);
  assert.ok(originalPlan, "development migration seeds all six inactive plans");
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const rpc = JSON.parse(String(init?.body)) as { method: string };
    if (rpc.method === "eth_chainId") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }), { status: 200 });
    }
    if (rpc.method === "eth_getTransactionByHash") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }), { status: 200 });
    }
    throw new Error(`Unexpected RPC method ${rpc.method}`);
  });

  try {
    await db.insert(appUsers).values([
      { clerkUserId: ownerId, role: "project_owner" },
      { clerkUserId: adminId, role: "admin" },
    ]);
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      name: "Payment route fixture",
      description: "Fixture for verified project listing payment submission.",
      tokenName: "Fixture Token",
      tokenSymbol: "FIX",
      tokenDetails: "Fixture token details.",
      network: "Ethereum",
      smartContractDetails: "Fixture contract details.",
      website: "https://example.test",
    });
    await db.update(projectPricingPlans).set({
      name: "Temporary plan",
      priceUsd: "12.00",
      isActive: true,
      displayOrder: 6,
    }).where(eq(projectPricingPlans.planNumber, planNumber));
    await db.insert(projectPaymentMethods).values({
      id: methodId,
      label: "Temporary native payment",
      networkId: "ethereum",
      currencySymbol: "ETH",
      assetType: "native",
      tokenDecimals: 18,
      receivingAddress: recipient,
      isActive: true,
    });
    await db.insert(projectPlanPaymentAmounts).values({
      planNumber,
      paymentMethodId: methodId,
      tokenAmount: "0.5",
    });
    await db.insert(projectPaymentMethods).values({
      id: manualMethodId,
      label: "Temporary manual network payment",
      networkId: "solana",
      currencySymbol: "SOL",
      assetType: "native",
      tokenDecimals: 18,
      receivingAddress: manualRecipient,
      isActive: true,
    });
    await db.insert(projectPlanPaymentAmounts).values({
      planNumber,
      paymentMethodId: manualMethodId,
      tokenAmount: "25",
    });
    await db.insert(projects).values({
      id: manualProjectId,
      ownerUserId: ownerId,
      name: "Manual review payment fixture",
      description: "Fixture for an explicitly audited network without a live RPC adapter.",
      tokenName: "Fixture Token",
      tokenSymbol: "FIX",
      tokenDetails: "Fixture token details.",
      network: "Ethereum",
      smartContractDetails: "Fixture contract details.",
      website: "https://example.test",
    });
    await db.insert(projects).values({
      id: caseSensitiveHashProjectId,
      ownerUserId: ownerId,
      name: "Case-sensitive transaction fixture",
      description: "Fixture for non-EVM transaction identifiers.",
      tokenName: "Fixture Token",
      tokenSymbol: "FIX",
      tokenDetails: "Fixture token details.",
      network: "Ethereum",
      smartContractDetails: "Fixture contract details.",
      website: "https://example.test",
    });

    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json());
    app.use(authForTests());
    app.use("/api", paymentsRouter);
    app.use(errorHandler);

    const denied = await request(app).get("/api/admin/project-desk/pricing").set("x-test-user-id", ownerId);
    assert.equal(denied.status, 403, JSON.stringify(denied.body));
    const adminCatalog = await request(app).get("/api/admin/project-desk/pricing").set("x-test-user-id", adminId).expect(200);
    assert.equal(adminCatalog.body.plans.length, 6);
    assert.equal(adminCatalog.body.plans[5].priceUsd, "12.00");

    const ownerCatalog = await request(app).get("/api/project-desk/pricing").set("x-test-user-id", ownerId).expect(200);
    assert.equal(ownerCatalog.body.plans.length, 1);
    assert.equal(ownerCatalog.body.plans[0].paymentMethods[0].tokenAmount, "0.5");

    const submitted = await request(app)
      .post(`/api/project-desk/projects/${projectId}/payments`)
      .set("x-test-user-id", ownerId)
      .send({
        planNumber,
        paymentMethodId: methodId,
        transactionHash,
        proofObjectPath: null,
        proofSize: null,
      })
      .expect(201);
    assert.equal(submitted.body.status, "submitted");
    assert.equal(submitted.body.usdAmount, "12.00");
    assert.equal(submitted.body.tokenAmount, "0.5");
    assert.equal(submitted.body.planName, "Temporary plan");

    await assert.rejects(db.insert(projectPayments).values({
      receiptNumber: `ALP-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`,
      projectId,
      ownerUserId: ownerId,
      planNumber,
      planNameSnapshot: "Temporary plan",
      paymentMethodId: methodId,
      paymentMethodLabelSnapshot: "Temporary native payment",
      usdAmount: "12.00",
      tokenAmount: "0.5",
      networkId: "ethereum",
      currencySymbol: "ETH",
      assetType: "native",
      tokenContractAddress: null,
      tokenDecimals: 18,
      receivingAddress: recipient,
      transactionHash: `0x${"c".repeat(64)}`,
      normalizedTransactionHash: `0x${"c".repeat(64)}`,
      status: "submitted",
    }));

    await db.update(projectPricingPlans).set({ name: "Renamed plan", priceUsd: "20.00" })
      .where(eq(projectPricingPlans.planNumber, planNumber));
    await db.update(projectPaymentMethods).set({ label: "Renamed method" })
      .where(eq(projectPaymentMethods.id, methodId));
    const history = await request(app)
      .get(`/api/project-desk/projects/${projectId}/payments`)
      .set("x-test-user-id", ownerId)
      .expect(200);
    assert.equal(history.body.items[0].planName, "Temporary plan");
    assert.equal(history.body.items[0].paymentMethodLabel, "Temporary native payment");
    assert.equal(history.body.items[0].usdAmount, "12.00");
    assert.equal(history.body.items[0].status, "submitted");

    await request(app)
      .post(`/api/project-desk/projects/${projectId}/payments`)
      .set("x-test-user-id", ownerId)
      .send({
        planNumber,
        paymentMethodId: methodId,
        transactionHash,
        proofObjectPath: null,
        proofSize: null,
      })
      .expect(409);

    const manualSubmission = await request(app)
      .post(`/api/project-desk/projects/${manualProjectId}/payments`)
      .set("x-test-user-id", ownerId)
      .send({
        planNumber,
        paymentMethodId: manualMethodId,
        transactionHash: "SolanaCaseSensitiveTx",
        proofObjectPath: null,
        proofSize: null,
      })
      .expect(201);
    assert.equal(manualSubmission.body.status, "manual_review");
    assert.equal(manualSubmission.body.verificationType, null);

    const differentlyCasedTransaction = await request(app)
      .post(`/api/project-desk/projects/${caseSensitiveHashProjectId}/payments`)
      .set("x-test-user-id", ownerId)
      .send({
        planNumber,
        paymentMethodId: manualMethodId,
        transactionHash: "solanacasesensitivetx",
        proofObjectPath: null,
        proofSize: null,
      })
      .expect(201);
    assert.equal(differentlyCasedTransaction.body.status, "manual_review");

    await request(app)
      .post(`/api/admin/project-desk/payments/${manualSubmission.body.id}/verify`)
      .set("x-test-user-id", adminId)
      .send({ decision: "confirm", reason: null })
      .expect(400);
    const manuallyConfirmed = await request(app)
      .post(`/api/admin/project-desk/payments/${manualSubmission.body.id}/verify`)
      .set("x-test-user-id", adminId)
      .send({ decision: "confirm", reason: "Checked the transaction on the official Solana explorer." })
      .expect(200);
    assert.equal(manuallyConfirmed.body.status, "confirmed");
    assert.equal(manuallyConfirmed.body.verificationType, "manual");
    const audit = await db.select().from(projectPaymentAuditEvents)
      .where(eq(projectPaymentAuditEvents.paymentId, manualSubmission.body.id));
    assert.equal(audit.at(-1)?.action, "manual_verified");
    assert.equal(audit.at(-1)?.details.reason, "Checked the transaction on the official Solana explorer.");

    const adminQueue = await request(app)
      .get("/api/admin/project-desk/payments")
      .set("x-test-user-id", adminId)
      .expect(200);
    assert.ok(adminQueue.body.items.some((item: { id: string }) => item.id === manualSubmission.body.id));
    assert.ok((await db.select().from(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId))).length > 0);
  } finally {
    const projectIds = [projectId, manualProjectId, caseSensitiveHashProjectId];
    const paymentRows = await db.select({ id: projectPayments.id }).from(projectPayments)
      .where(inArray(projectPayments.projectId, projectIds));
    const paymentIds = paymentRows.map(({ id }) => id);
    if (paymentIds.length) {
      await db.delete(projectPaymentAuditEvents).where(inArray(projectPaymentAuditEvents.paymentId, paymentIds));
    }
    await db.delete(projectPayments).where(inArray(projectPayments.projectId, projectIds));
    await db.delete(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(projectPlanPaymentAmounts).where(inArray(projectPlanPaymentAmounts.paymentMethodId, [methodId, manualMethodId]));
    await db.delete(projectPaymentMethods).where(inArray(projectPaymentMethods.id, [methodId, manualMethodId]));
    await db.update(projectPricingPlans).set({
      name: originalPlan.name,
      description: originalPlan.description,
      priceUsd: originalPlan.priceUsd,
      isActive: originalPlan.isActive,
      displayOrder: originalPlan.displayOrder,
      updatedBy: originalPlan.updatedBy,
    }).where(eq(projectPricingPlans.planNumber, planNumber));
    await db.delete(projects).where(inArray(projects.id, projectIds));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, adminId));
  }
});

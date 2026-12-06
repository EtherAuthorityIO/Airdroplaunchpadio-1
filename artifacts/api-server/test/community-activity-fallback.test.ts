import { test } from "node:test";
import assert from "node:assert/strict";
import { selectCommunityFallback } from "../src/lib/community-activity-fallback";
import { canRecordCommunityPageVisit } from "../src/lib/community-page-activity";
import type { Request } from "express";

test("idle examples have explicit demo provenance, no invented country/time, and never fake financial activity", () => {
  const items = selectCommunityFallback([], ["user_joined", "project_viewed", "blog_viewed", "task_completed", "claim_verified", "deposit_verified", "withdrawal_verified"]);
  assert.equal(items.length, 4);
  for (const item of items) {
    assert.equal(item.source, "demo");
    assert.equal(item.countryName, null);
    assert.equal(item.countryCode, null);
    assert.equal(item.occurredAt, null);
    assert.match(item.message, /^Example:/);
    assert.doesNotMatch(item.eventType, /verified/);
  }
  assert.deepEqual(selectCommunityFallback([], []), []);
  assert.deepEqual(selectCommunityFallback([], ["claim_verified"]), []);
});

test("history preserves original evidence and deduplicates messages before adding safe examples", () => {
  const record = { id: "00000000-0000-4000-8000-000000000010", eventType: "user_joined" as const, message: "A participant from India joined Airdrop Launchpad.", countryName: "India", countryCode: "IN", createdAt: "2026-01-02T00:00:00.000Z" };
  const result = selectCommunityFallback([record, { ...record, id: "00000000-0000-4000-8000-000000000011" }], ["user_joined"]);
  assert.equal(result.length, 2);
  assert.equal(result[0].source, "historical");
  assert.equal(result[0].occurredAt, record.createdAt);
  assert.equal(result[0].countryCode, "IN");
  assert.equal(result[1].source, "demo");
  const abundant = selectCommunityFallback([record, { ...record, message: "Second recorded event" }, { ...record, message: "Third recorded event" }], ["user_joined"]);
  assert.ok(abundant.every((item) => item.source === "historical"));
});

test("page activity excludes bots, HEAD and privacy opt-outs", () => {
  const req = (headers: Record<string, string>, method = "GET") => ({ method, get: (key: string) => headers[key] }) as Request;
  assert.equal(canRecordCommunityPageVisit(req({ "user-agent": "Mozilla/5.0 Chrome/130" })), true);
  for (const ua of ["curl/8", "Googlebot", "HeadlessChrome", ""]) assert.equal(canRecordCommunityPageVisit(req({ "user-agent": ua })), false);
  assert.equal(canRecordCommunityPageVisit(req({ "user-agent": "Mozilla/5.0", dnt: "1" })), false);
  assert.equal(canRecordCommunityPageVisit(req({ "user-agent": "Mozilla/5.0", "sec-gpc": "1" })), false);
  assert.equal(canRecordCommunityPageVisit(req({ "user-agent": "Mozilla/5.0" }, "HEAD")), false);
});

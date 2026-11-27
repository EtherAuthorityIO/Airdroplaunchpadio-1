import { test } from "node:test";
import assert from "node:assert/strict";
import { isConfiguredSuperAdminEmail } from "../src/lib/super-admin-bootstrap";

test("Super Admin bootstrap requires a configured verified email match", () => {
  assert.equal(isConfiguredSuperAdminEmail("owner@example.com", undefined), false);
  assert.equal(isConfiguredSuperAdminEmail("owner@example.com", ""), false);
  assert.equal(isConfiguredSuperAdminEmail("owner@example.com", "not-an-email"), false);
  assert.equal(isConfiguredSuperAdminEmail("owner@example.com", "other@example.com"), false);
  assert.equal(isConfiguredSuperAdminEmail("owner@example.com", " owner@example.com "), true);
});

test("Gmail dot and plus aliases resolve to the configured verified mailbox", () => {
  assert.equal(isConfiguredSuperAdminEmail("owner@gmail.com", "o.w.n.e.r+admin@gmail.com"), true);
  assert.equal(isConfiguredSuperAdminEmail("owner@gmail.com", "other@gmail.com"), false);
});

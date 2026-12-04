import { test } from "node:test";
import assert from "node:assert/strict";
import { canAccessPanel, panelAccessForUser } from "../src/lib/panel-access";

test("regular users can open only the user panel", () => {
  assert.equal(canAccessPanel("user", "active", "user"), true);
  assert.equal(canAccessPanel("user", "active", "project_desk"), false);
  assert.equal(canAccessPanel("user", "active", "admin"), false);
});

test("project owners do not gain administrator access from panel selection", () => {
  assert.equal(canAccessPanel("project_owner", "active", "user"), true);
  assert.equal(canAccessPanel("project_owner", "active", "project_desk"), true);
  assert.equal(canAccessPanel("project_owner", "active", "admin"), false);
});

test("administrator roles remain inside the Admin panel while Super Admin has all three panels", () => {
  assert.equal(canAccessPanel("admin", "active", "admin"), true);
  assert.equal(canAccessPanel("admin", "active", "project_desk"), false);
  assert.equal(canAccessPanel("admin", "active", "project_desk", true), true);
  assert.equal(canAccessPanel("admin", "active", "admin", true), true);
  assert.equal(canAccessPanel("super_admin", "active", "user"), true);
  assert.equal(canAccessPanel("super_admin", "active", "project_desk"), true);
  assert.equal(canAccessPanel("super_admin", "active", "admin"), true);
});

test("an explicit Project Desk grant adds only that panel to an active Admin", () => {
  assert.equal(panelAccessForUser({
    role: "admin",
    status: "active",
    projectDeskAccess: false,
  }, "project_desk"), false);
  assert.equal(panelAccessForUser({
    role: "admin",
    status: "active",
    projectDeskAccess: true,
  }, "project_desk"), true);
  assert.equal(panelAccessForUser({
    role: "admin",
    status: "active",
    projectDeskAccess: true,
  }, "admin"), true);
});

test("suspended accounts are denied every panel", () => {
  for (const role of ["user", "project_owner", "admin", "super_admin"] as const) {
    for (const panel of ["user", "project_desk", "admin"] as const) {
      assert.equal(canAccessPanel(role, "suspended", panel), false);
    }
  }
  assert.equal(canAccessPanel("admin", "suspended", "project_desk", true), false);
});

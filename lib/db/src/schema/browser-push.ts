import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";

export const browserPushSettings = pgTable("browser_push_settings", {
  id: text("id").primaryKey().default("primary"),
  enabled: boolean("enabled").notNull().default(false),
  publicKey: text("public_key"),
  privateKeyCipher: text("private_key_cipher"),
  contactSubject: text("contact_subject").notNull().default("mailto:contact@airdroplaunchpad.com"),
  ttlSeconds: integer("ttl_seconds").notNull().default(86400),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("browser_push_singleton", sql`${t.id} = 'primary'`), check("browser_push_ttl_valid", sql`${t.ttlSeconds} BETWEEN 60 AND 2419200`)]);

export const browserPushSubscriptions = pgTable("browser_push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  endpointHash: text("endpoint_hash").notNull(),
  identityHash: text("identity_hash").notNull(),
  subscriptionCipher: text("subscription_cipher").notNull(),
  managementHash: text("management_hash").notNull(),
  active: boolean("active").notNull().default(true),
  disabledReason: text("disabled_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("browser_push_endpoint_unique").on(t.endpointHash), index("browser_push_active_idx").on(t.active)]);

export const browserPushNotifications = pgTable("browser_push_notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  version: integer("version").notNull().default(1),
  title: text("title").notNull(),
  message: text("message").notNull(),
  destinationUrl: text("destination_url"),
  mediaId: uuid("media_id").references((): AnyPgColumn => browserPushMedia.id, { onDelete: "set null" }),
  mediaKind: text("media_kind").notNull().default("image"),
  status: text("status").notNull().default("draft"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  queuedAt: timestamp("queued_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  failureCode: text("failure_code"),
  createdBy: text("created_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("browser_push_notification_status", sql`${t.status} IN ('draft','scheduled','sending','sent','partial','failed')`),
  check("browser_push_media_kind", sql`${t.mediaKind} IN ('image','icon')`),
  check("browser_push_version_positive", sql`${t.version} > 0`),
  index("browser_push_due_idx").on(t.status, t.scheduledAt),
]);

export const browserPushDeliveries = pgTable("browser_push_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  notificationId: uuid("notification_id").notNull().references(() => browserPushNotifications.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").notNull().references(() => browserPushSubscriptions.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"),
  httpStatus: integer("http_status"),
  reason: text("reason"),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  displayRequestedAt: timestamp("display_requested_at", { withTimezone: true }),
  clickedAt: timestamp("clicked_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("browser_push_delivery_unique").on(t.notificationId, t.subscriptionId),
  index("browser_push_delivery_queue_idx").on(t.status, t.createdAt),
  check("browser_push_delivery_status", sql`${t.status} IN ('pending','attempting','accepted','failed','unknown','skipped')`),
]);

export const browserPushMedia = pgTable("browser_push_media", {
  id: uuid("id").primaryKey().defaultRandom(),
  notificationId: uuid("notification_id").notNull().references((): AnyPgColumn => browserPushNotifications.id, { onDelete: "cascade" }),
  objectPath: text("object_path").notNull(),
  temporaryObjectPath: text("temporary_object_path"),
  contentType: text("content_type"),
  size: integer("size"),
  width: integer("width"),
  height: integer("height"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

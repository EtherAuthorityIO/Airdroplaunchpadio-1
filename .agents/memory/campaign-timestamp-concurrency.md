---
name: Campaign timestamp concurrency
description: Prevent false optimistic-update conflicts when PostgreSQL timestamps are read through JavaScript Date.
---

When an API handler reads a PostgreSQL `timestamptz` into a JavaScript `Date`, the value is reduced to millisecond precision. Comparing that `Date` to the stored timestamp with exact equality can falsely report a conflict when PostgreSQL retained sub-millisecond digits.

**Why:** Campaign updates must not fail just because database timestamp precision exceeds JavaScript's. Optimistic concurrency must still reject a second writer that used stale data.

**How to apply:** Without adding a version column, match the stored timestamp within the one-millisecond interval represented by the read `Date`, then set the next timestamp to at least one millisecond after the observed value. Apply this to campaign updates that use timestamp-based concurrency checks.

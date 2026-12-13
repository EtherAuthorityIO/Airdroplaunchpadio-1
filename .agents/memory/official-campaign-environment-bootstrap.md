---
name: Official campaign environment bootstrap
description: Production initialization policy for the platform-owned campaign settings singleton.
---

Publishing schema changes does not copy development database rows into production. If the official-campaign settings singleton is absent in an environment, initialize only its empty defaults through an Admin-only, idempotent action. Do not copy development campaign configuration or enable a production campaign without explicit authorization.

**Why:** Production can have the new table but lack its required settings row, which causes official campaign reads to fail. Development campaign content is not approved production content.

**How to apply:** After publishing schema and code, have an Admin initialize the empty settings record in that environment, then configure and review production campaign details separately.

---
name: Generated query validation quirks
description: Non-obvious Orval query coercion and generated export-name collisions.
---

Normalize numeric-enum query values before applying generated validators, and map invalid input to a readable 400 response.

**Why:** the current generator coerces ordinary numeric query fields but emits numeric enums as unions of number literals without coercion. HTTP supplies strings, so an otherwise valid enum query can fail unless normalized first.

**How to apply:** inspect generated schemas when adding new query types; do not assume all numeric query validators have identical coercion. Do not allow request-validation errors to become generic server errors.

## Generated export names

Keep generated validators usable when an operation has both path parameters and
query parameters: explicitly resolve conflicting exports in the maintained
package entry point, not inside regenerated files. Prefer named request-body
schemas over inline bodies when their generated names also collide.

**Why:** Orval can give a runtime path validator and a plain query-parameter type
the same exported name. Wildcard re-exports then fail even though each generated
file is individually valid. Inline request-body names can collide similarly.

**How to apply:** prefer the runtime validator in the validation package's
explicit export; consume client query types from the client SDK. Regeneration
must remain repeatable without hand-editing generated output.

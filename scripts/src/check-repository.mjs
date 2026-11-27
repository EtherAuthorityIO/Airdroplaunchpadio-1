import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

// This is a narrow credential-hygiene check, not a full security audit.
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" })
  .split("\0").filter(Boolean);
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bsk_(?:live|test)_[A-Za-z0-9]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /postgres(?:ql)?:\/\/[^:\s/'"]+:[^@\s/'"]+@/,
];
const violations = [];
for (const file of files) {
  if (/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith(".env.example")) {
    violations.push(file);
    continue;
  }
  if (!/\.(?:ts|tsx|js|mjs|json|ya?ml|toml|md|sql|sh|py)$/.test(file)) continue;
  try {
    if (statSync(file).size > 1_000_000) continue;
    if (patterns.some((pattern) => pattern.test(readFileSync(file, "utf8")))) violations.push(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
if (violations.length) {
  process.stderr.write(`Credential hygiene check failed in:\n${[...new Set(violations)].join("\n")}\n`);
  process.exit(1);
}
process.stdout.write(`Credential hygiene check passed for ${files.length} repository files. No credential values are printed.\n`);

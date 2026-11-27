import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
process.chdir(root);
if (process.env.APP_ENV !== "development" || process.env.NODE_ENV === "production") {
  throw new Error("Foundation verification requires an explicitly configured DEVELOPMENT database.");
}
const results = [];
const destination = path.join(root, "generated-artifacts/phase-1");
mkdirSync(destination, { recursive: true });

function run(label, args, cwd = root) {
  process.stdout.write(`\n=== ${label} ===\n`);
  const started = Date.now();
  const result = spawnSync("pnpm", args, {
    cwd, env: { ...process.env, CI: "true" }, encoding: "utf8", timeout: 180_000,
    maxBuffer: 5_000_000,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  process.stdout.write(output);
  const passed = result.status === 0;
  results.push({ label, passed, durationMs: Date.now() - started, exitCode: result.status });
  // Logs contain command output only; application credentials are never inspected.
  writeFileSync(path.join(destination, `${results.length}.log`), output);
  if (!passed) throw new Error(`${label} failed; see generated-artifacts/phase-1/${results.length}.log`);
}

try {
  const clean = mkdtempSync(path.join(tmpdir(), "airdrop-foundation-install-"));
  try {
    for (const filename of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
      copyFileSync(path.join(root, filename), path.join(clean, filename));
    }
    const packages = ["scripts", ...["artifacts", "lib"].flatMap(parent =>
      readdirSync(path.join(root, parent), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => `${parent}/${entry.name}`))];
    for (const pkg of packages) {
      mkdirSync(path.join(clean, pkg), { recursive: true });
      copyFileSync(path.join(root, pkg, "package.json"), path.join(clean, pkg, "package.json"));
    }
    run("Clean frozen-lockfile dependency installation", ["install", "--frozen-lockfile", "--offline"], clean);
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }
  run("Development migrations", ["--filter", "@workspace/db", "run", "migrate:dev"]);
  run("Idempotent migration rerun", ["--filter", "@workspace/db", "run", "migrate:dev"]);
  run("API contract generation", ["--filter", "@workspace/api-spec", "run", "codegen"]);
  run("Unit, API, database and frontend component tests", ["run", "test"]);
  run("Full typecheck and production builds", ["run", "build"]);
  run("Repository credential hygiene", ["run", "check:secrets"]);
} finally {
  writeFileSync(path.join(destination, "verification.json"), JSON.stringify({
    executedAt: new Date().toISOString(), environment: "development",
    allPassed: results.length === 7 && results.every(result => result.passed), results,
  }, null, 2));
}

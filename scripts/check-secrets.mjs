import { execFileSync } from "node:child_process";
import { readFileSync, lstatSync } from "node:fs";
import path from "node:path";

const run = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const files = run(["ls-files", "--cached", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
const forbiddenName = (file) => {
  const base = path.basename(file).toLowerCase();
  if (base === ".env.example" || base === ".dev.vars.example" || base.endsWith(".example.json")) return false;
  return base === ".env" || base.startsWith(".env.") || base === ".dev.vars" ||
    base.startsWith(".dev.vars.") || /^(?:credentials?|agent\.local\.json)$/.test(base) ||
    /\.(?:pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(base) ||
    [".secrets", "secrets", ".credentials", "credentials"].some((part) => file.toLowerCase().split("/").includes(part));
};
const patterns = [
  ["private key", /-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ["OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ["npm token", /\bnpm_[A-Za-z0-9]{30,}\b/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["bearer credential", /Authorization\s*[:=]\s*Bearer\s+[A-Za-z0-9._~+/-]{24,}/i],
  ["credential assignment", /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\b\s*[:=]\s*["']?(?!REPLACE_WITH_|YOUR_|EXAMPLE|PLACEHOLDER)[A-Za-z0-9_./+=-]{24,}/i]
];
const findings = [];
const privatePathPattern = /\/(?:home|Users)\/(?!YOUR_USER\/|username\/|example\/|user\/)[^/\s]+\//;
function scan(label, file, content) {
  if (forbiddenName(file)) {
    findings.push(`${label}:${file}: forbidden local credential file`);
    return;
  }
  if (content.includes(0)) return;
  const source = content.toString("utf8");
  if (privatePathPattern.test(source) && file !== "scripts/check-secrets.mjs") {
    findings.push(`${label}:${file}: possible personal absolute path`);
  }
  for (const [name, pattern] of patterns) {
    if (pattern.test(source)) findings.push(`${label}:${file}: possible ${name}`);
  }
}
for (const file of files) {
  try {
    const metadata = lstatSync(file);
    if (metadata.isFile() && metadata.size <= 5_000_000) scan("worktree", file, readFileSync(file));
  } catch {}
}

try {
  const wrangler = JSON.parse(readFileSync("apps/cloudflare/wrangler.jsonc", "utf8"));
  if (wrangler.routes || wrangler.vars) findings.push("worktree:apps/cloudflare/wrangler.jsonc: deployment-specific routes/vars must stay private");
} catch {
  findings.push("worktree:apps/cloudflare/wrangler.jsonc: invalid public configuration");
}

// Scan every reachable historical tree as well as the current worktree.
const commits = run(["rev-list", "--all"]).split("\n").filter(Boolean);
for (const commit of commits) {
  const entries = execFileSync("git", ["ls-tree", "-r", "-z", commit], { maxBuffer: 32 * 1024 * 1024 }).toString().split("\0").filter(Boolean);
  for (const entry of entries) {
    const match = entry.match(/^\d+ blob ([a-f0-9]+)\t(.+)$/s);
    if (!match) continue;
    const [, blob, file] = match;
    const content = execFileSync("git", ["cat-file", "blob", blob], { maxBuffer: 8 * 1024 * 1024 });
    scan(`history:${commit.slice(0, 10)}`, file, content);
  }
}

if (findings.length) {
  process.stderr.write("Potential secrets detected; do not publish:\n");
  for (const finding of [...new Set(findings)]) process.stderr.write(` - ${finding}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Secret scan passed (${files.length} worktree files, ${commits.length} commits checked).\n`);
}

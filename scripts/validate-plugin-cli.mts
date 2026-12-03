import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { errorMessage, isRecord } from '../src/domain/guards.ts';
import { isMainEntry } from '../src/platform/main-entry.ts';

const VALIDATE_TIMEOUT_MS = 60_000;
const VALIDATE_MAX_BUFFER = 4 * 1024 * 1024;
/** Plugin directory and its marketplace catalog, both checked by the official validator. */
export const PLUGIN_VALIDATE_TARGETS: readonly string[] = ['.', '.claude-plugin/marketplace.json'];

function textField(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function formatIssues(label: string, kind: string, issues: unknown): string[] {
  if (!Array.isArray(issues)) return [];
  return issues.map((raw: unknown) => {
    const issue = isRecord(raw) ? raw : {};
    return `[${kind}] ${label} ${textField(issue.path, '(root)')}: ${textField(issue.message, 'validation issue')}`;
  });
}

/** Evaluates `claude plugin validate --strict --json` output; strict mode turns every warning into a failure. */
export function evaluateClaudePluginValidationReport(rawJson: string, target: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return [`claude plugin validate --json (${target}) produced invalid JSON: ${errorMessage(err)}`];
  }
  if (!isRecord(parsed)) return [`claude plugin validate --json (${target}) expected a top-level JSON object`];
  const errors: string[] = [];
  const sections = [parsed.manifest, ...(Array.isArray(parsed.contents) ? parsed.contents : [])];
  for (const section of sections) {
    if (!isRecord(section)) continue;
    const label = typeof section.file === 'string' ? path.basename(section.file) : target;
    errors.push(...formatIssues(label, 'error', section.errors), ...formatIssues(label, 'warning', section.warnings));
  }
  if (parsed.success !== true && errors.length === 0) {
    errors.push(`claude plugin validate (${target}) reported failure without details`);
  }
  return errors;
}

export function runOfficialPluginValidate(
  rootDir: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
): number {
  const errors: string[] = [];
  for (const target of PLUGIN_VALIDATE_TARGETS) {
    const res = spawnSync('claude', ['plugin', 'validate', '--strict', '--json', target], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: VALIDATE_TIMEOUT_MS,
      maxBuffer: VALIDATE_MAX_BUFFER,
      windowsHide: true,
    });
    if (res.error) {
      errors.push(`failed to invoke claude for ${target}: ${res.error.message}`);
      continue;
    }
    const jsonStart = (res.stdout ?? '').indexOf('{');
    if (jsonStart < 0) {
      errors.push(`claude plugin validate (${target}) printed no JSON (exit ${String(res.status)})`);
      continue;
    }
    errors.push(...evaluateClaudePluginValidationReport(res.stdout.slice(jsonStart), target));
  }
  if (errors.length > 0) {
    process.stderr.write(`validate:plugin failed:\n${errors.map((err) => `  - ${err}`).join('\n')}\n`);
    return 1;
  }
  process.stdout.write('[OK] validate:plugin passed (claude plugin validate --strict)\n');
  return 0;
}

if (isMainEntry(import.meta.url)) {
  process.exitCode = runOfficialPluginValidate();
}

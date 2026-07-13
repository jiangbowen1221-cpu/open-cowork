import fs from 'node:fs';
import path from 'node:path';
import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import { globSync } from 'glob';
import type {
  ArtifactSchemaValidationResult,
  ArtifactValidationReport,
  SkillArtifactContract,
} from '../../renderer/types';
import { isPathWithinRoot } from '../tools/path-containment';

interface ValidateArtifactsInput {
  workspacePath: string;
  skillRoot: string;
  contract: SkillArtifactContract;
}

interface RunArtifactValidationWithRepairInput extends ValidateArtifactsInput {
  repair: (prompt: string, attempt: number, report: ArtifactValidationReport) => Promise<void>;
}

export interface ArtifactValidationRepairResult {
  report: ArtifactValidationReport;
  repairAttempts: number;
}

interface SkillManifest {
  artifacts?: SkillArtifactContract;
}

function resolveContainedPath(root: string, relativePath: string, label: string): string {
  if (!relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error(`${label} path is outside its allowed root: ${relativePath}`);
  }
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relativePath);
  if (!isPathWithinRoot(resolved, resolvedRoot)) {
    throw new Error(`${label} path attempts to escape its allowed root: ${relativePath}`);
  }
  return resolved;
}

function validateContract(contract: SkillArtifactContract): void {
  if (contract.version !== 1 || !Array.isArray(contract.outputs) || contract.outputs.length === 0) {
    throw new Error('Artifact contract must declare version 1 and at least one output');
  }
  for (const output of contract.outputs) {
    if (!output.pattern?.trim() || !output.schema?.trim()) {
      throw new Error('Each artifact output requires pattern and schema');
    }
    if (
      path.isAbsolute(output.pattern) ||
      output.pattern.split(/[\\/]+/).some((segment) => segment === '..')
    ) {
      throw new Error(`Artifact pattern attempts to escape the workspace: ${output.pattern}`);
    }
  }
}

export function loadSkillArtifactContract(skillRoot: string): SkillArtifactContract | undefined {
  const manifestPath = path.join(path.resolve(skillRoot), 'skill.json');
  if (!fs.existsSync(manifestPath)) return undefined;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SkillManifest;
  if (!manifest.artifacts) return undefined;
  validateContract(manifest.artifacts);
  return manifest.artifacts;
}

function formatAjvErrors(filePath: string, errors: ErrorObject[] | null | undefined): string[] {
  return (errors || []).map((error) => {
    const location = error.instancePath || '/';
    const detail = error.message || error.keyword;
    const parameter =
      error.keyword === 'required' && typeof error.params.missingProperty === 'string'
        ? ` (${error.params.missingProperty})`
        : error.keyword === 'minLength' && typeof error.params.limit === 'number'
          ? ` (${error.params.limit})`
          : '';
    return `${filePath} ${location}: ${detail}${parameter}`;
  });
}

function buildAjv(skillRoot: string): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });
  const schemaFiles = globSync('**/*.schema.json', {
    cwd: skillRoot,
    absolute: true,
    nodir: true,
  });
  for (const schemaFile of schemaFiles) {
    const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8')) as Record<string, unknown>;
    const relativePath = path.relative(skillRoot, schemaFile).replace(/\\/g, '/');
    const schemaId = typeof schema.$id === 'string' ? schema.$id : relativePath;
    if (!ajv.getSchema(schemaId)) ajv.addSchema(schema, schemaId);
  }
  return ajv;
}

function getValidator(ajv: Ajv, schemaPath: string): ValidateFunction {
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
  const schemaId = typeof schema.$id === 'string' ? schema.$id : undefined;
  return (schemaId ? ajv.getSchema(schemaId) : undefined) || ajv.compile(schema);
}

export async function validateArtifacts(
  input: ValidateArtifactsInput
): Promise<ArtifactValidationReport> {
  const workspacePath = path.resolve(input.workspacePath);
  const skillRoot = path.resolve(input.skillRoot);
  validateContract(input.contract);
  const ajv = buildAjv(skillRoot);
  const matchedFiles = new Set<string>();
  const schemaResults: ArtifactSchemaValidationResult[] = [];
  const errors: string[] = [];

  for (const output of input.contract.outputs) {
    const schemaPath = resolveContainedPath(skillRoot, output.schema, 'Schema');
    if (!fs.existsSync(schemaPath) || !fs.statSync(schemaPath).isFile()) {
      errors.push(`Schema file is missing: ${output.schema}`);
      continue;
    }
    const files = globSync(output.pattern, {
      cwd: workspacePath,
      absolute: true,
      nodir: true,
      dot: false,
    });
    if (files.length === 0 && output.required !== false) {
      errors.push(`Required artifact is missing: ${output.pattern}`);
      continue;
    }
    const validate = getValidator(ajv, schemaPath);
    for (const filePath of files) {
      if (!isPathWithinRoot(filePath, workspacePath)) {
        throw new Error(`Artifact path is outside the workspace: ${filePath}`);
      }
      const relativePath = path.relative(workspacePath, filePath).replace(/\\/g, '/');
      matchedFiles.add(relativePath);
      const result: ArtifactSchemaValidationResult = {
        path: relativePath,
        schemaPath: path.relative(skillRoot, schemaPath).replace(/\\/g, '/'),
        valid: false,
        errors: [],
      };
      try {
        const value = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
        result.valid = Boolean(validate(value));
        result.errors = formatAjvErrors(relativePath, validate.errors);
      } catch (error) {
        result.errors = [
          `${relativePath}: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
        ];
      }
      if (!result.valid) errors.push(...result.errors);
      schemaResults.push(result);
    }
  }

  return {
    contractFound: true,
    passed: errors.length === 0,
    matchedFiles: [...matchedFiles].sort(),
    schemaResults,
    errors,
    checkedAt: Date.now(),
  };
}

function buildArtifactRepairPrompt(report: ArtifactValidationReport, attempt: number): string {
  return [
    '<artifact_validation_repair>',
    `Machine validation failed after execution. Repair attempt ${attempt} of 2.`,
    'Inspect the existing output files before editing. Fix only the reported contract violations; do not restart the whole task or invent missing source facts.',
    'Exact validation errors:',
    ...report.errors.map((error) => `- ${error}`),
    'After editing, save the required artifacts at the same paths. Do not merely claim that validation passed.',
    '</artifact_validation_repair>',
  ].join('\n');
}

export async function runArtifactValidationWithRepair(
  input: RunArtifactValidationWithRepairInput
): Promise<ArtifactValidationRepairResult> {
  const maxRepairAttempts = Math.min(Math.max(input.contract.maxRepairAttempts ?? 2, 0), 2);
  let report = await validateArtifacts(input);
  let repairAttempts = 0;

  while (!report.passed && repairAttempts < maxRepairAttempts) {
    repairAttempts += 1;
    await input.repair(buildArtifactRepairPrompt(report, repairAttempts), repairAttempts, report);
    report = await validateArtifacts(input);
  }

  return { report, repairAttempts };
}

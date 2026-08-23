import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { HarnessPermissionMode, HarnessRuntimeConfig } from '../config/config-store';

export interface ResolvedHarnessRuntime {
  mode: 'source' | 'package';
  repoPath: string;
  homePath: string;
  cliPath: string;
  loaderPath?: string;
  tsconfigPath?: string;
}

export interface HarnessRuntimeStatus {
  ready: boolean;
  repoPath: string;
  homePath: string;
  checks: {
    repository: boolean;
    dependencies: boolean;
    settings: boolean;
    credentials: boolean;
  };
  errors: string[];
}

export interface HarnessProvisionInput {
  homePath?: string;
  baseURL: string;
  model: string;
  models?: string[];
  apiKey: string;
}

export interface HarnessProvisionResult {
  homePath: string;
  settingsPath: string;
  credentialsPath: string;
  provider: 'dashscope';
  model: string;
  models: string[];
  credentialsConfigured: true;
}

function configuredPath(value: string, fallback: string | undefined): string {
  const candidate = value.trim() || fallback?.trim() || '';
  return candidate ? resolve(candidate) : '';
}

function isDirectory(path: string): boolean {
  try {
    return Boolean(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function locateHarnessInstallation(
  root: string
):
  | { mode: 'source'; packagePath: string; cliPath: string; tsconfigPath: string }
  | { mode: 'package'; packagePath: string; cliPath: string }
  | null {
  if (!root) return null;
  const sourcePackage = join(root, 'package.json');
  const sourceCli = join(root, 'apps', 'cli', 'src', 'bin.ts');
  if (existsSync(sourcePackage) && existsSync(sourceCli)) {
    return {
      mode: 'source',
      packagePath: sourcePackage,
      cliPath: sourceCli,
      tsconfigPath: join(root, 'tsconfig.json'),
    };
  }
  const packageRoots = [root, join(root, 'node_modules', '@deepseek-ai', 'dsh')];
  for (const packageRoot of packageRoots) {
    const packagePath = join(packageRoot, 'package.json');
    const cliPath = join(packageRoot, 'lib', 'bin.js');
    if (existsSync(packagePath) && existsSync(cliPath)) {
      return { mode: 'package', packagePath, cliPath };
    }
  }
  return null;
}

export function getHarnessRuntimeStatus(
  config: HarnessRuntimeConfig,
  env: NodeJS.ProcessEnv = process.env
): HarnessRuntimeStatus {
  const bundledRuntime = process.resourcesPath
    ? join(process.resourcesPath, 'deepseek-harness')
    : undefined;
  const repoPath = configuredPath(
    config.repoPath,
    env.DEEPSEEK_HARNESS_REPO || env.DSH_REPO || bundledRuntime
  );
  const defaultHome = env.USERPROFILE ? join(env.USERPROFILE, '.dsh') : undefined;
  const homePath = configuredPath(config.homePath, env.DSH_HOME || defaultHome);
  const installation = locateHarnessInstallation(repoPath);
  const settingsPath = homePath ? join(homePath, 'settings.yaml') : '';
  const credentialsPath = homePath ? join(homePath, '.credentials.yaml') : '';
  let dependencies = false;
  if (installation) {
    try {
      const requireFromInstallation = createRequire(installation.packagePath);
      dependencies =
        installation.mode === 'source'
          ? Boolean(requireFromInstallation.resolve('tsx/esm'))
          : Boolean(requireFromInstallation.resolve('@deepseek-ai/dsh-app-boot'));
    } catch {
      dependencies = false;
    }
  }
  const checks = {
    repository: isDirectory(repoPath) && Boolean(installation),
    dependencies,
    settings: Boolean(settingsPath) && existsSync(settingsPath),
    credentials: Boolean(credentialsPath) && existsSync(credentialsPath),
  };
  const errors: string[] = [];
  if (!repoPath) errors.push('未配置 DeepSeek-Harness 仓库目录。');
  else if (!checks.repository) {
    errors.push('目录中未找到源码入口，或 npm 安装包 node_modules/@deepseek-ai/dsh。');
  }
  if (checks.repository && !checks.dependencies) errors.push('Harness 运行依赖不完整。');
  if (!homePath) errors.push('未配置 DSH_HOME。');
  else {
    if (!checks.settings) errors.push('DSH_HOME 缺少 settings.yaml。');
    if (!checks.credentials) errors.push('DSH_HOME 缺少 .credentials.yaml。');
  }
  return {
    ready: Object.values(checks).every(Boolean),
    repoPath,
    homePath,
    checks,
    errors,
  };
}

export function resolveHarnessRuntime(
  config: HarnessRuntimeConfig,
  env: NodeJS.ProcessEnv = process.env
): ResolvedHarnessRuntime {
  const status = getHarnessRuntimeStatus(config, env);
  if (!status.ready) {
    throw new Error(`DeepSeek-Harness 尚未就绪：${status.errors.join(' ')}`);
  }
  const installation = locateHarnessInstallation(status.repoPath);
  if (!installation) {
    throw new Error('DeepSeek-Harness 运行入口在体检后消失。');
  }
  return {
    mode: installation.mode,
    repoPath: status.repoPath,
    homePath: status.homePath,
    cliPath: installation.cliPath,
    loaderPath:
      installation.mode === 'source'
        ? pathToFileURL(createRequire(installation.packagePath).resolve('tsx/esm')).href
        : undefined,
    tsconfigPath: installation.mode === 'source' ? installation.tsconfigPath : undefined,
  };
}

export function resolveHarnessPermissionMode(
  configured: HarnessPermissionMode,
  openCoworkMode: 'guided' | 'full_access'
): 'workspace-write' | 'danger-full-access' {
  if (configured === 'workspace-write' || configured === 'danger-full-access') {
    return configured;
  }
  return openCoworkMode === 'full_access' ? 'danger-full-access' : 'workspace-write';
}

export function buildHarnessChildEnvironment(input: {
  base?: NodeJS.ProcessEnv;
  homePath: string;
  tsconfigPath?: string;
  permissionMode: 'workspace-write' | 'danger-full-access';
  electronProcess?: boolean;
  extra?: Record<string, string | undefined>;
}): NodeJS.ProcessEnv {
  const base = input.base || process.env;
  const safeNames = new Set([
    'PATH',
    'Path',
    'PATHEXT',
    'SYSTEMROOT',
    'SystemRoot',
    'WINDIR',
    'COMSPEC',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'PROGRAMFILES(X86)',
    'PROGRAMW6432',
    'COMMONPROGRAMFILES',
    'COMMONPROGRAMFILES(X86)',
    'HOMEDRIVE',
    'HOMEPATH',
    'USERNAME',
    'OS',
    'NUMBER_OF_PROCESSORS',
    'PROCESSOR_ARCHITECTURE',
    'PROCESSOR_IDENTIFIER',
    'LANG',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'NODE_EXTRA_CA_CERTS',
  ]);
  const childEnv: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(base)) {
    if (safeNames.has(name) && value !== undefined) {
      childEnv[name] = value;
    }
  }
  childEnv.DSH_HOME = input.homePath;
  childEnv.DSH_TELEMETRY_MODE = 'DISABLED';
  childEnv.DSH_PERMISSION_MODE = input.permissionMode;
  if (input.tsconfigPath) {
    childEnv.TSX_TSCONFIG_PATH = input.tsconfigPath;
  }
  if (input.electronProcess) {
    childEnv.ELECTRON_RUN_AS_NODE = '1';
  }
  for (const [name, value] of Object.entries(input.extra || {})) {
    if (value !== undefined) childEnv[name] = value;
  }
  return childEnv;
}

export function validateHarnessWorkingDirectory(cwd: string): string {
  const resolved = isAbsolute(cwd) ? resolve(cwd) : resolve(cwd);
  if (!isDirectory(resolved)) {
    throw new Error(`Harness 工作目录不存在或不是文件夹：${resolved}`);
  }
  return resolved;
}

function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

function validateSingleLine(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized || /[\r\n\0]/.test(normalized)) {
    throw new Error(`${label} 不能为空或包含换行。`);
  }
  return normalized;
}

function normalizeCompatibleBaseURL(value: string): string {
  const normalized = validateSingleLine(value, '模型服务地址').replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('模型服务地址不是有效 URL。');
  }
  const loopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new Error('模型服务地址必须使用 HTTPS；仅本机服务允许 HTTP。');
  }
  return normalized;
}

/**
 * Creates a self-contained DSH_HOME without placing the API key in open-cowork's
 * config store or packaged application resources.
 */
export function provisionHarnessHome(
  input: HarnessProvisionInput,
  env: NodeJS.ProcessEnv = process.env
): HarnessProvisionResult {
  const fallbackHome = env.DSH_HOME || (env.USERPROFILE ? join(env.USERPROFILE, '.dsh') : '');
  const homePath = configuredPath(input.homePath || '', fallbackHome);
  if (!homePath) throw new Error('无法确定 DSH_HOME，请先选择运行目录。');
  const baseURL = normalizeCompatibleBaseURL(input.baseURL);
  const model = validateSingleLine(input.model, '默认模型');
  const apiKey = validateSingleLine(input.apiKey, 'API Key');
  const models = Array.from(
    new Set([model, ...(input.models || []).map((value) => value.trim()).filter(Boolean)])
  );
  if (models.some((value) => /[\r\n\0]/.test(value))) {
    throw new Error('模型名称不能包含换行。');
  }
  mkdirSync(homePath, { recursive: true });
  const settingsPath = join(homePath, 'settings.yaml');
  const credentialsPath = join(homePath, '.credentials.yaml');
  const settings = [
    'agent-default-model:',
    '  provider: dashscope',
    `  model: ${yamlScalar(model)}`,
    '',
    'llm-pi-ai:',
    '  providers:',
    '    dashscope:',
    '      displayName: "Alibaba Cloud DashScope (OpenAI compatible)"',
    '      apiKeyEnv: DASHSCOPE_API_KEY',
    '      api: openai-completions',
    `      baseURL: ${yamlScalar(baseURL)}`,
    '      compat:',
    '        thinkingFormat: deepseek',
    '      models:',
    ...models.flatMap((id) => [
      `        - id: ${yamlScalar(id)}`,
      `          name: ${yamlScalar(id)}`,
    ]),
    '',
  ].join('\n');
  writeFileSync(settingsPath, settings, { encoding: 'utf8', mode: 0o600 });
  writeFileSync(credentialsPath, `DASHSCOPE_API_KEY: ${yamlScalar(apiKey)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    chmodSync(credentialsPath, 0o600);
  } catch {
    // Windows ACLs are managed by the user's profile directory.
  }
  return {
    homePath,
    settingsPath,
    credentialsPath,
    provider: 'dashscope',
    model,
    models,
    credentialsConfigured: true,
  };
}

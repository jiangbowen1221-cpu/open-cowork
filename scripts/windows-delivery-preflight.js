#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const RELEASE_DIR = path.join(PROJECT_ROOT, 'release');
const PACKAGED_APP_ARCHIVE = path.join(RELEASE_DIR, 'win-unpacked', 'resources', 'app.asar');
const PACKAGED_IDENTITY_AUDIT = path.join(__dirname, 'audit-packaged-app-identity.js');

const EXPECTED_PACKAGE_PATTERNS = [
  {
    label: '客户受控安装包',
    pattern: /^阿拉丁智能系统-3\.3\.1-win-x64-.*-客户受控安装包\.zip$/,
    mustHavePrivateKey: false,
    mustHaveAdminLauncher: false,
    mustHaveNodeExe: false,
    requiredEntries: [
      /一键安装-客户受控\.cmd$/,
      /install-customer\.ps1$/,
      /THIRD-PARTY-NOTICES\.md$/,
      /Apache-2\.0\.txt$/,
    ],
  },
  {
    label: '内部自用安装包',
    pattern: /^阿拉丁智能系统-3\.3\.1-win-x64-.*-内部自用安装包\.zip$/,
    mustHavePrivateKey: false,
    mustHaveAdminLauncher: false,
    mustHaveNodeExe: false,
    requiredEntries: [
      /一键安装-内部自用\.cmd$/,
      /install-internal\.ps1$/,
      /THIRD-PARTY-NOTICES\.md$/,
      /Apache-2\.0\.txt$/,
    ],
  },
  {
    label: '授权管理后台',
    pattern: /^阿拉丁智能系统-授权管理后台-.*-仅自己保管\.zip$/,
    mustHavePrivateKey: true,
    mustHaveAdminLauncher: true,
    mustHaveNodeExe: true,
    requiredEntries: [
      /^双击打开授权管理后台\.cmd$/,
      /^授权后台使用说明-先读我\.txt$/,
      /^线上部署说明-公网授权服务\.txt$/,
      /license-server[\\/]start-admin\.cmd$/,
    ],
  },
];

function findLatestPackage(spec) {
  const matches = fs
    .readdirSync(RELEASE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && spec.pattern.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(RELEASE_DIR, entry.name);
      return { file: entry.name, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return matches[0] || null;
}

function sha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function listZipEntries(zipPath) {
  const script = [
    "$ZipPath = [Environment]::GetEnvironmentVariable('YUMA_PREFLIGHT_ZIP_PATH');",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
    '$archive=[System.IO.Compression.ZipFile]::OpenRead($ZipPath);',
    'try { $archive.Entries | ForEach-Object { $_.FullName } } finally { $archive.Dispose() }',
  ].join(' ');
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    {
      encoding: 'utf8',
      env: { ...process.env, YUMA_PREFLIGHT_ZIP_PATH: path.resolve(zipPath) },
    }
  );
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function inspectPackage(spec) {
  const latest = findLatestPackage(spec);
  if (!latest) {
    return { ...spec, file: '(not found)', Exists: false };
  }

  const entries = listZipEntries(latest.fullPath);
  return {
    ...spec,
    file: latest.file,
    fullPath: latest.fullPath,
    Exists: true,
    SizeMB: Math.round((fs.statSync(latest.fullPath).size / 1024 / 1024) * 10) / 10,
    SHA256: sha256(latest.fullPath),
    EntryCount: entries.length,
    Entries: entries,
    HasPrivateKey: entries.some((entry) => /private-key/i.test(entry)),
    HasAdminLauncher:
      entries.some((entry) => /^双击打开授权管理后台\.cmd$/i.test(entry)) &&
      entries.some((entry) => /license-server[\\/]start-admin\.cmd/i.test(entry)),
    HasNodeExe: entries.some((entry) =>
      /resources[\\/]node[\\/]win32-x64[\\/]node\.exe/i.test(entry)
    ),
    ExeEntries: entries.filter((entry) => /\.exe$/i.test(entry)).slice(0, 5),
  };
}

function findDesktopShortcuts() {
  if (process.platform !== 'win32') {
    return [];
  }

  const script = [
    '$ErrorActionPreference="SilentlyContinue";',
    '$shell=New-Object -ComObject WScript.Shell;',
    '$dirs=@([Environment]::GetFolderPath("Desktop"),[Environment]::GetFolderPath("CommonDesktopDirectory"))',
    '| Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique;',
    '$rows=@();',
    'foreach($dir in $dirs){',
    'Get-ChildItem -LiteralPath $dir -Filter "*.lnk" | ForEach-Object {',
    'try {',
    '$s=$shell.CreateShortcut($_.FullName);',
    '$target=[string]$s.TargetPath;',
    'if($target -match "阿拉丁|驭马|yuma-agent"){',
    '$rows += [pscustomobject]@{Shortcut=$_.FullName;Target=$target;WorkingDirectory=[string]$s.WorkingDirectory}',
    '}',
    '} catch {}',
    '}',
    '}',
    '$rows | ConvertTo-Json -Depth 3',
  ].join(' ');

  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
  }).trim();
  if (!output) {
    return [];
  }
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function isStaleDesktopShortcut(shortcut) {
  const target = String(shortcut.Target || '');
  return (
    target.includes('D:\\软件下载\\新版驭马智能体\\yuma-agent') ||
    /\\yuma-agent\\阿拉丁智能系统\.exe$/i.test(target) ||
    /\\yuma-agent\\驭马智能体\.exe$/i.test(target)
  );
}

function runInstalledAppSmokeTest(shortcuts) {
  if (process.platform !== 'win32') {
    return { Skipped: true, Reason: 'non-Windows platform' };
  }

  const shortcut = shortcuts.find((item) => {
    const target = String(item.Target || '');
    return /\\阿拉丁智能系统\.exe$/i.test(target) || /\\驭马智能体\.exe$/i.test(target);
  });
  if (!shortcut) {
    return { Skipped: true, Reason: 'desktop shortcut not found' };
  }

  const target = String(shortcut.Target || '');
  if (!fs.existsSync(target)) {
    return {
      Skipped: false,
      Passed: false,
      Target: target,
      Error: 'desktop shortcut target does not exist',
    };
  }

  const result = spawnSync(target, ['--smoke-test'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });

  return {
    Skipped: false,
    Passed: result.status === 0,
    Target: target,
    Status: result.status,
    Error: result.error ? result.error.message : '',
    Output: `${result.stdout || ''}${result.stderr || ''}`.trim().slice(-2000),
  };
}

function getInstalledSmokeProblems(installedSmoke) {
  if (installedSmoke.Skipped) {
    return [
      `Installed desktop app smoke test was skipped: ${installedSmoke.Reason || 'unknown reason'}`,
    ];
  }
  if (!installedSmoke.Passed) {
    return [
      'Installed desktop app smoke test failed. Check better-sqlite3 native module ABI or stale install directory.',
    ];
  }
  return [];
}

function runPackagedAppIdentityAudit() {
  if (!fs.existsSync(PACKAGED_APP_ARCHIVE)) {
    return {
      Passed: false,
      Archive: PACKAGED_APP_ARCHIVE,
      Error: 'release/win-unpacked/resources/app.asar not found',
      Output: '',
    };
  }

  const result = spawnSync(process.execPath, [PACKAGED_IDENTITY_AUDIT, PACKAGED_APP_ARCHIVE], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  return {
    Passed: result.status === 0,
    Archive: PACKAGED_APP_ARCHIVE,
    Status: result.status,
    Error: result.error ? result.error.message : '',
    Output: `${result.stdout || ''}${result.stderr || ''}`.trim().slice(-4000),
  };
}

function validatePackageInspection(row) {
  const problems = [];
  if (!row.Exists) {
    problems.push(`缺少包：${row.label}`);
    return problems;
  }
  if (row.HasPrivateKey !== row.mustHavePrivateKey) {
    problems.push(`${row.label} 私钥状态异常：HasPrivateKey=${row.HasPrivateKey}`);
  }
  if (row.HasAdminLauncher !== row.mustHaveAdminLauncher) {
    problems.push(`${row.label} 启动器状态异常：HasAdminLauncher=${row.HasAdminLauncher}`);
  }
  if (row.HasNodeExe !== row.mustHaveNodeExe) {
    problems.push(`${row.label} 内置 node 状态异常：HasNodeExe=${row.HasNodeExe}`);
  }
  for (const requiredEntry of row.requiredEntries || []) {
    if (!row.Entries.some((entry) => requiredEntry.test(entry))) {
      problems.push(`${row.label} 缺少必要文件：${requiredEntry}`);
    }
  }
  return problems;
}

function main() {
  const scope = (process.argv[2] || 'all').trim().toLowerCase();
  if (!['all', 'customer', 'internal', 'admin'].includes(scope)) {
    throw new Error(
      'Usage: node scripts/windows-delivery-preflight.js [all|customer|internal|admin]'
    );
  }
  const scopeIndex = { customer: 0, internal: 1, admin: 2 };
  const selectedPatterns =
    scope === 'all' ? EXPECTED_PACKAGE_PATTERNS : [EXPECTED_PACKAGE_PATTERNS[scopeIndex[scope]]];
  const packageRows = selectedPatterns.map(inspectPackage);
  const shortcuts = findDesktopShortcuts();
  const staleShortcuts = shortcuts.filter(isStaleDesktopShortcut);
  const installedSmoke = runInstalledAppSmokeTest(shortcuts);
  const packagedIdentityAudit = runPackagedAppIdentityAudit();
  const problems = packageRows.flatMap(validatePackageInspection);

  console.log('\n=== 阿拉丁智能系统交付自检 ===\n');
  for (const row of packageRows) {
    console.log(`[${row.label}] ${row.file}`);
    console.log(`  Exists: ${row.Exists}`);
    if (row.Exists) {
      console.log(`  SizeMB: ${row.SizeMB}`);
      console.log(`  SHA256: ${row.SHA256}`);
      console.log(`  EntryCount: ${row.EntryCount}`);
      console.log(`  HasPrivateKey: ${row.HasPrivateKey}`);
      console.log(`  HasAdminLauncher: ${row.HasAdminLauncher}`);
      console.log(`  HasNodeExe: ${row.HasNodeExe}`);
      console.log(`  ExeEntries: ${(row.ExeEntries || []).join('; ')}`);
    }
    console.log('');
  }

  console.log('=== 桌面快捷方式检查 ===');
  if (shortcuts.length === 0) {
    console.log('未发现阿拉丁/驭马相关桌面快捷方式。');
  } else {
    for (const shortcut of shortcuts) {
      console.log(`Shortcut: ${shortcut.Shortcut}`);
      console.log(`Target:   ${shortcut.Target}`);
      console.log(`Stale:    ${isStaleDesktopShortcut(shortcut)}`);
    }
  }

  if (staleShortcuts.length > 0) {
    problems.push(`发现 ${staleShortcuts.length} 个指向旧 D 盘/yuma-agent 解压目录的桌面快捷方式`);
  }

  console.log('\n=== 结论 ===');
  console.log('\n=== Installed Desktop App Smoke Test ===');
  if (installedSmoke.Skipped) {
    console.log(`Skipped: ${installedSmoke.Reason}`);
  } else {
    console.log(`Target: ${installedSmoke.Target}`);
    console.log(`Passed: ${installedSmoke.Passed}`);
    console.log(`ExitCode: ${installedSmoke.Status}`);
    if (installedSmoke.Error) {
      console.log(`Error: ${installedSmoke.Error}`);
    }
  }
  problems.push(...getInstalledSmokeProblems(installedSmoke));

  console.log('\n=== Packaged Application Identity Audit ===');
  console.log(`Archive: ${packagedIdentityAudit.Archive}`);
  console.log(`Passed: ${packagedIdentityAudit.Passed}`);
  if (packagedIdentityAudit.Output) {
    console.log(packagedIdentityAudit.Output);
  }
  if (packagedIdentityAudit.Error) {
    console.log(`Error: ${packagedIdentityAudit.Error}`);
  }
  if (!packagedIdentityAudit.Passed) {
    problems.push('Packaged application identity audit failed.');
  }

  if (problems.length === 0) {
    console.log('PASS：交付包结构正确，未发现旧桌面入口。');
    return;
  }

  console.log('WARN：发现需要处理的事项：');
  for (const problem of problems) {
    console.log(`- ${problem}`);
  }
  process.exitCode = 2;
}

if (require.main === module) {
  main();
}

module.exports = {
  EXPECTED_PACKAGE_PATTERNS,
  findDesktopShortcuts,
  findLatestPackage,
  inspectPackage,
  isStaleDesktopShortcut,
  getInstalledSmokeProblems,
  runPackagedAppIdentityAudit,
  runInstalledAppSmokeTest,
};

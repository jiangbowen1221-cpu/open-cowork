#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..');
const RELEASE_DIR = path.join(PROJECT_ROOT, 'release');
const INTERNAL_PACKAGE_PATTERN = '阿拉丁智能系统-3.3.1-win-x64-*-内部自用安装包.zip';
const LAUNCHER_NAME = '本机切换到内部新版-双击我.cmd';
const LOCAL_INSTALL_PS1_NAME = 'local-internal-install.ps1';
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

function launcherCmdContent() {
  return `@echo off\r
setlocal\r
cd /d "%~dp0"\r
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0${LOCAL_INSTALL_PS1_NAME}"\r
exit /b %ERRORLEVEL%\r
`;
}

function launcherPs1Content() {
  return `$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

Write-Host ''
Write-Host '阿拉丁智能系统 - 本机切换到内部新版'
Write-Host ''
Write-Host '这个脚本会做三件事：'
Write-Host '1. 解压内部自用安装包到 release\\_local-internal-install'
Write-Host '2. 运行内部包里的“一键安装-内部自用.cmd”'
Write-Host '3. 一键安装脚本会清理旧桌面入口/旧解压版程序入口'
Write-Host ''
Write-Host '默认保留聊天记录和配置，不会清理 AppData。'
Write-Host '当前旧桌面入口如指向 D:\\软件下载\\新版驭马智能体\\yuma-agent，会在确认后被清理。'
Write-Host ''

$answer = Read-Host '确认开始本机切换？输入 Y 继续，其他内容取消'
if ($answer -notin @('Y', 'y')) {
  Write-Host '已取消。'
  exit 1
}

$package = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '${INTERNAL_PACKAGE_PATTERN}' |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if ($null -eq $package) {
  Write-Host '找不到内部自用安装包：'
  Write-Host (Join-Path $PSScriptRoot '${INTERNAL_PACKAGE_PATTERN}')
  exit 2
}

$packagePath = $package.FullName
$outputDir = Join-Path $PSScriptRoot '_local-internal-install'

Write-Host '将使用最新内部自用安装包：'
Write-Host $packagePath

if (Test-Path -LiteralPath $outputDir) {
  Remove-Item -LiteralPath $outputDir -Recurse -Force
}
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null

Write-Host ''
Write-Host '正在解压内部自用安装包...'
Expand-Archive -LiteralPath $packagePath -DestinationPath $outputDir -Force

$installCmd = Join-Path $outputDir '一键安装-内部自用.cmd'
if (-not (Test-Path -LiteralPath $installCmd)) {
  Write-Host '解压后找不到一键安装脚本：'
  Write-Host $installCmd
  exit 3
}

Write-Host ''
Write-Host '正在启动内部自用一键安装...'
& $installCmd
exit $LASTEXITCODE
`;
}

function writeUtf8BomFile(targetPath, content) {
  fs.writeFileSync(targetPath, Buffer.concat([UTF8_BOM, Buffer.from(content, 'utf8')]));
}

function findLatestInternalPackage() {
  const matches = fs
    .readdirSync(RELEASE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => /^阿拉丁智能系统-3\.3\.1-win-x64-.*-内部自用安装包\.zip$/.test(name))
    .map((name) => {
      const fullPath = path.join(RELEASE_DIR, name);
      return { name, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return matches[0] || null;
}

function main() {
  const latestPackage = findLatestInternalPackage();
  if (!latestPackage) {
    throw new Error(`Internal package not found: ${path.join(RELEASE_DIR, INTERNAL_PACKAGE_PATTERN)}`);
  }
  const launcherPath = path.join(RELEASE_DIR, LAUNCHER_NAME);
  const ps1Path = path.join(RELEASE_DIR, LOCAL_INSTALL_PS1_NAME);
  fs.writeFileSync(launcherPath, launcherCmdContent(), 'ascii');
  writeUtf8BomFile(ps1Path, launcherPs1Content());
  console.log(`[local-install-launcher] ${launcherPath}`);
  console.log(`[local-install-launcher] ${ps1Path}`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`[local-install-launcher] ${error.message}`);
    process.exit(1);
  }
}

module.exports = {
  INTERNAL_PACKAGE_PATTERN,
  LAUNCHER_NAME,
  LOCAL_INSTALL_PS1_NAME,
  findLatestInternalPackage,
  launcherCmdContent,
  launcherPs1Content,
};

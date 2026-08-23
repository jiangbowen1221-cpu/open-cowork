#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const RELEASE_DIR = path.resolve(
  process.env.YUMA_RELEASE_DIR || path.join(PROJECT_ROOT, 'release')
);
const APP_INSTALLER = path.join(RELEASE_DIR, '阿拉丁智能系统-3.3.1-win-x64.exe');
const WIN_UNPACKED_RESOURCES = path.join(RELEASE_DIR, 'win-unpacked', 'resources');
const LICENSE_BYPASS_MARKER = path.join(WIN_UNPACKED_RESOURCES, 'yuma-license-disabled.flag');
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

function timestamp() {
  return (
    process.env.YUMA_DELIVERY_TIMESTAMP ||
    new Date().toISOString().replace(/[-:]/g, '').replace(/T/, '-').slice(0, 13)
  );
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function removeIfExists(targetPath) {
  if (fs.existsSync(targetPath)) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
}

function copyFileRequired(source, target) {
  if (!fs.existsSync(source)) {
    throw new Error(`Required file not found: ${source}`);
  }
  ensureDir(path.dirname(target));
  fs.copyFileSync(source, target);
}

function copyThirdPartyNotices(targetDir) {
  const files = [
    ['THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'],
    [path.join('third-party-licenses', 'Apache-2.0.txt'), 'Apache-2.0.txt'],
  ];
  return files.map(([source, target]) => {
    const targetPath = path.join(targetDir, target);
    copyFileRequired(path.join(PROJECT_ROOT, source), targetPath);
    return targetPath;
  });
}

function copyLicenseServerFiles(targetDir) {
  const files = ['.env.example', 'README.md', 'server.js', 'start-admin.cmd', 'start-admin.js'];
  ensureDir(targetDir);
  for (const file of files) {
    copyFileRequired(path.join(PROJECT_ROOT, 'license-server', file), path.join(targetDir, file));
  }
}

function writeFile(target, content) {
  ensureDir(path.dirname(target));
  fs.writeFileSync(target, content, 'utf8');
}

function writeUtf8BomFile(target, content) {
  ensureDir(path.dirname(target));
  fs.writeFileSync(target, Buffer.concat([UTF8_BOM, Buffer.from(content, 'utf8')]));
}

function zipDirectory(sourceDir, zipPath) {
  const command = [
    "$ErrorActionPreference = 'Stop';",
    "$SourceDir = [Environment]::GetEnvironmentVariable('YUMA_PACKAGE_ZIP_SOURCE');",
    "$ZipPath = [Environment]::GetEnvironmentVariable('YUMA_PACKAGE_ZIP_TARGET');",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
    '[System.IO.Compression.ZipFile]::CreateFromDirectory(',
    '$SourceDir,',
    '$ZipPath,',
    '[System.IO.Compression.CompressionLevel]::Optimal,',
    '$false',
    ');',
  ].join(' ');
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
    {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        YUMA_PACKAGE_ZIP_SOURCE: path.resolve(sourceDir),
        YUMA_PACKAGE_ZIP_TARGET: path.resolve(zipPath),
      },
    }
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`PowerShell ZipFile compression failed with exit code ${result.status}`);
  }
  if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size === 0) {
    throw new Error(`PowerShell reported success but the ZIP is missing or empty: ${zipPath}`);
  }
  return Promise.resolve();
}

function assertAppVariant(variant) {
  if (!['customer', 'internal'].includes(variant)) {
    throw new Error('Usage: node scripts/package-windows-delivery.js app <customer|internal>');
  }
  if (!fs.existsSync(APP_INSTALLER)) {
    throw new Error(`Windows installer not found: ${APP_INSTALLER}`);
  }

  const hasBypassMarker = fs.existsSync(LICENSE_BYPASS_MARKER);
  if (variant === 'customer' && hasBypassMarker) {
    throw new Error('Customer build must not contain yuma-license-disabled.flag');
  }
  if (variant === 'internal' && !hasBypassMarker) {
    throw new Error('Internal build must contain yuma-license-disabled.flag');
  }
}

function appReadme(variant) {
  if (variant === 'customer') {
    const onlineServerUrl = String(
      process.env.YUMA_LICENSE_SERVER_URL_FOR_BUILD || process.env.YUMA_LICENSE_SERVER_URL || ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (onlineServerUrl) {
      return `阿拉丁智能系统 - 客户在线受控安装包

用途：发给客户安装。此包连接在线授权平台，需要你在后台签发的 YUMA-ONL 授权码才能激活。

授权平台：${onlineServerUrl}

安装建议：
1. 双击“一键安装-客户受控.cmd”，默认保留 AppData 聊天记录和配置。
2. 安装后打开软件，把客户授权码粘贴到激活页面。
3. 可在授权后台设置有效期、机器数、离线宽限期，并随时停用或释放机器席位。

DeepSeek-Harness 模型配置：
1. 打开“设置 → DeepSeek-Harness”，填写兼容 OpenAI 的 HTTPS 接口、API Key、默认模型和可用模型列表。
2. 点击“一键初始化”，密钥只写入本机独立的 DSH_HOME，不会进入安装包或 open-cowork 配置。
3. 健康检查通过后即可在桌面端创建任务；需要浏览器入口时，在同一页面启动官方 Web 端。

说明：
- 客户端只包含授权平台地址和公钥，不包含管理员令牌或签名私钥。
- 客户离线时间超过授权码设置的宽限期后，需要重新联网校验。
- 安装器内包含旧桌面快捷方式修复逻辑。
`;
    }
    return `阿拉丁智能系统 - 客户受控安装包

用途：发给客户安装。此包需要授权码激活，不能作为内部自用免授权包。

安装建议：
1. 如客户机器以前解压运行过旧版，双击“一键安装-客户受控.cmd”。默认保留 AppData 聊天记录/配置。
2. 安装后打开软件，如出现激活页，让客户把页面上的机器码和公司名称发回。
3. 在授权管理后台生成“离线机器授权码”，把授权码发给客户粘贴激活。

DeepSeek-Harness 模型配置：
1. 打开“设置 → DeepSeek-Harness”，填写兼容 OpenAI 的 HTTPS 接口、API Key、默认模型和可用模型列表。
2. 点击“一键初始化”，密钥只写入本机独立的 DSH_HOME，不会进入安装包或 open-cowork 配置。
3. 健康检查通过后即可在桌面端创建任务；需要浏览器入口时，在同一页面启动官方 Web 端。

说明：
- 本客户包为离线机器码授权模式：绑定机器、可设置到期时间。
- 离线授权码发出后不能远程撤销；如果需要随时在线停用客户，需要部署公网授权服务器并重新打在线客户包。
- 安装器内已包含旧桌面快捷方式修复逻辑，会清理指向旧 D 盘解压目录的桌面快捷方式。
`;
  }

  return `阿拉丁智能系统 - 内部自用安装包

用途：仅供你自己安装使用。此包为内部自用版，不需要授权码。

安装建议：
1. 双击“一键安装-内部自用.cmd”。
2. 这个脚本会先清理旧桌面入口/旧解压版程序入口，再启动内部版安装器。
3. 安装后从新的桌面快捷方式或开始菜单打开。

说明：
- 这个包不要发客户，因为它是不受限内部包。
- 默认不会清理聊天记录和配置。
- 安装器内已包含旧桌面快捷方式修复逻辑，会清理指向旧 D 盘解压目录的桌面快捷方式。
`;
}

function appInstallCmd(_variant, _exeName, ps1Name) {
  return `@echo off\r
setlocal\r
cd /d "%~dp0"\r
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0${ps1Name}"\r
exit /b %ERRORLEVEL%\r
`;
}

function appInstallPs1(variant, exeName) {
  const label = variant === 'customer' ? '客户受控版' : '内部自用版';
  return `$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

Write-Host ''
Write-Host '阿拉丁智能系统${label}安装助手'
Write-Host ''
Write-Host '这个脚本会先清理旧桌面快捷方式和旧解压版程序入口。'
Write-Host '默认保留聊天记录和配置，不会清理 AppData。'
Write-Host ''

$answer = Read-Host '确认继续安装？输入 Y 继续，其他内容取消'
if ($answer -notin @('Y', 'y')) {
  Write-Host '已取消。'
  exit 1
}

$cleanupPs1 = Join-Path $PSScriptRoot '阿拉丁智能系统-旧版本清理.ps1'
if (-not (Test-Path -LiteralPath $cleanupPs1)) {
  Write-Host '找不到旧版本清理工具：'
  Write-Host $cleanupPs1
  exit 2
}

Write-Host ''
Write-Host '正在清理旧入口...'
& $cleanupPs1 -Silent
$cleanupExitCode = $LASTEXITCODE
if ($cleanupExitCode -ge 2) {
  Write-Host '清理工具返回错误，请查看上方信息后手动处理。'
  exit 2
}

$installer = Join-Path $PSScriptRoot '${exeName}'
if (-not (Test-Path -LiteralPath $installer)) {
  Write-Host '找不到安装器：'
  Write-Host $installer
  exit 3
}

Write-Host ''
Write-Host '正在启动安装器...'
$targetDir = Join-Path $env:LOCALAPPDATA 'Programs\\阿拉丁智能系统'
Write-Host 'Install directory:'
Write-Host $targetDir
Start-Process -FilePath $installer -ArgumentList @('/currentuser', "/D=$targetDir")
exit 0
`;
}

async function packageApp(variant) {
  assertAppVariant(variant);

  const label = variant === 'customer' ? '客户受控安装包' : '内部自用安装包';
  const exeName =
    variant === 'customer'
      ? '阿拉丁智能系统-3.3.1-win-x64-客户受控版.exe'
      : '阿拉丁智能系统-3.3.1-win-x64-内部自用版.exe';
  const readmeName = variant === 'customer' ? 'README-客户安装说明.txt' : 'README-内部安装说明.txt';
  const installCmdName = variant === 'customer' ? '一键安装-客户受控.cmd' : '一键安装-内部自用.cmd';
  const installPs1Name = variant === 'customer' ? 'install-customer.ps1' : 'install-internal.ps1';
  const baseDir = path.join(RELEASE_DIR, `阿拉丁智能系统-3.3.1-win-x64-${timestamp()}-${label}`);
  const zipPath = `${baseDir}.zip`;

  removeIfExists(baseDir);
  removeIfExists(zipPath);
  ensureDir(baseDir);

  copyFileRequired(APP_INSTALLER, path.join(baseDir, exeName));
  copyFileRequired(
    path.join(RELEASE_DIR, '阿拉丁智能系统-旧版本清理.cmd'),
    path.join(baseDir, '阿拉丁智能系统-旧版本清理.cmd')
  );
  copyFileRequired(
    path.join(RELEASE_DIR, '阿拉丁智能系统-旧版本清理.ps1'),
    path.join(baseDir, '阿拉丁智能系统-旧版本清理.ps1')
  );
  writeFile(path.join(baseDir, readmeName), appReadme(variant));
  copyThirdPartyNotices(baseDir);
  fs.writeFileSync(
    path.join(baseDir, installCmdName),
    appInstallCmd(variant, exeName, installPs1Name),
    'ascii'
  );
  writeUtf8BomFile(path.join(baseDir, installPs1Name), appInstallPs1(variant, exeName));

  await zipDirectory(baseDir, zipPath);
  console.log(`[package:windows] ${variant} delivery package: ${zipPath}`);
  return zipPath;
}

function adminRootLauncherCmd() {
  return `@echo off\r
setlocal\r
cd /d "%~dp0"\r
call "%~dp0license-server\\start-admin.cmd"\r
exit /b %ERRORLEVEL%\r
`;
}

function adminQuickStartReadme() {
  return `阿拉丁智能系统授权后台 - 先读我

这个包只给你自己保管，不要发给客户。
里面包含授权私钥，可以给客户生成授权码。

一、怎么打开后台
1. 解压这个压缩包。
2. 双击根目录里的“双击打开授权管理后台.cmd”。
3. 浏览器会自动打开授权管理后台页面。
4. 命令窗口不要关，关掉窗口后台就会停止。

二、客户离线授权怎么做
1. 客户安装“客户受控安装包”。
2. 客户打开软件后，如果出现激活页，让客户把“机器码”和“客户公司名”发给你。
3. 你打开授权后台，在“离线机器授权码”区域填写客户公司名、机器码、有效天数和功能模块。
4. 点击生成，复制 YUMA-LIC-v1... 授权码发给客户。
5. 客户把授权码粘贴到软件激活页，即可使用。

三、在线授权怎么做
1. 如果后台只是跑在你本机，只能用于你本机管理和测试。
2. 如果要客户联网后可远程停用、续费、释放机器位，需要把 license-server 部署到公网 HTTPS。
3. 部署后，把客户安装包里的授权服务地址配置成你的公网 HTTPS 地址，再重新打客户包。
4. 在线授权码以 YUMA-ONL- 开头，可在后台停用授权码、停用客户、释放机器位。

四、你能控制什么
- 有效期：可以设置客户能用多少天。
- 机器数量：可以限制一台机器或多台机器。
- 功能模块：可以填写 desktop,cad,knowledge 等。
- 在线模式：可以停用客户、停用授权码、释放机器位。
- 离线模式：可以绑定机器和有效期，但授权码发出后不能远程撤销。

五、最重要的边界
- 私钥文件 yuma-license-private-key-DO-NOT-SHARE.pem 绝对不能发给客户。
- 客户只拿“客户受控安装包”和你生成的授权码。
- 这个系统能防止普通转发安装包后直接使用，但任何纯客户端授权都不能做到百分百防破解。
`;
}

function adminOnlineDeploymentReadme() {
  return `阿拉丁智能系统授权后台 - 线上部署说明

先说结论：
- 只在你自己电脑上双击后台包：适合给客户生成离线机器授权码。
- 想远程停用、续费、释放机器位：必须把授权后台部署到公网 HTTPS。
- 客户包里不能放私钥，只能放授权服务器地址。

一、线上部署最小条件
1. 一台你能长期控制的服务器。
2. 一个 HTTPS 域名，例如 https://license.example.com。
3. 服务器上能运行 Node.js。
4. 私钥文件 yuma-license-private-key-DO-NOT-SHARE.pem 只放在服务器安全目录，不发客户。

二、服务器启动环境变量
YUMA_LICENSE_ADMIN_TOKEN=一串很长的管理员口令
YUMA_LICENSE_PRIVATE_KEY_FILE=C:\\secure\\yuma-license-private-key-DO-NOT-SHARE.pem
YUMA_LICENSE_DB=C:\\secure\\aladdin-license-server.json
YUMA_LICENSE_HOST=127.0.0.1
YUMA_LICENSE_PORT=8787

启动命令：
node license-server\\server.js

三、反向代理
把公网 HTTPS 域名代理到：
http://127.0.0.1:8787

可以用 Nginx、宝塔、IIS ARR、云服务器网关等方式。
不要把 8787 端口裸露到公网 HTTP。

四、重新打客户包
线上后台部署好以后，在打客户受控安装包时设置：
推荐命令：
npm run build:win:customer:online -- https://license.example.com

这样客户安装后会访问你的公网授权后台完成在线激活和后续校验。

五、后台能控制什么
- 停用客户：客户名下授权整体不可用。
- 停用授权码：某个 YUMA-ONL 授权码不可用。
- 释放机器位：客户换电脑后释放旧机器。
- 调整有效期：续费或缩短授权。
- 调整机器数量：从 1 台扩到多台。
- 调整功能模块：例如 desktop,cad,knowledge。

六、在线和离线的区别
- 在线授权码 YUMA-ONL-...：依赖公网授权服务，可以远程停用和续费。
- 离线授权码 YUMA-LIC-v1...：绑定机器码和有效期，客户断网也能用，但发出后不能远程撤销。

七、给客户发什么
只发：
1. 客户受控安装包。
2. 授权码。

不要发：
1. 授权后台包。
2. yuma-license-private-key-DO-NOT-SHARE.pem。
3. release/license-admin-keys-current 目录。
`;
}

function adminReadme() {
  return `阿拉丁智能系统 - 授权管理后台

这个包只给你自己保管，绝对不要发给客户，因为里面包含私钥。

使用方式：
1. 解压本包。
2. 双击 license-server\\start-admin.cmd。
3. 浏览器会自动打开授权后台。
4. 客户受控包默认使用“离线机器授权码”：客户把激活页机器码和公司名发给你，你在后台“生成离线机器授权码”，复制 YUMA-LIC-v1... 发回给客户。
5. 如果以后部署公网授权服务器，可以用在线授权码 YUMA-ONL-... 做远程停用/释放机器席位。

控制边界：
- 离线机器授权码：可绑定机器、可设置到期时间；发出后不能远程撤销。
- 在线授权码：需要公网授权服务器；可以在后台停用授权码、停用客户、释放机器席位。
`;
}

async function packageLicenseAdmin() {
  const baseDir = path.join(RELEASE_DIR, `阿拉丁智能系统-授权管理后台-${timestamp()}-仅自己保管`);
  const zipPath = `${baseDir}.zip`;

  console.log(`[package:windows] preparing license admin directory: ${baseDir}`);
  removeIfExists(baseDir);
  removeIfExists(zipPath);
  ensureDir(baseDir);

  console.log('[package:windows] copying license server files...');
  copyLicenseServerFiles(path.join(baseDir, 'license-server'));
  console.log('[package:windows] copying license keypair...');
  copyFileRequired(
    path.join(
      RELEASE_DIR,
      'license-admin-keys-current',
      'yuma-license-private-key-DO-NOT-SHARE.pem'
    ),
    path.join(
      baseDir,
      'release',
      'license-admin-keys-current',
      'yuma-license-private-key-DO-NOT-SHARE.pem'
    )
  );
  copyFileRequired(
    path.join(RELEASE_DIR, 'license-admin-keys-current', 'yuma-license-public-key.pem'),
    path.join(baseDir, 'release', 'license-admin-keys-current', 'yuma-license-public-key.pem')
  );
  console.log('[package:windows] copying bundled node.exe...');
  copyFileRequired(
    path.join(PROJECT_ROOT, 'resources/node/win32-x64/node.exe'),
    path.join(baseDir, 'resources/node/win32-x64/node.exe')
  );
  if (
    !fs.existsSync(
      path.join(
        baseDir,
        'release',
        'license-admin-keys-current',
        'yuma-license-private-key-DO-NOT-SHARE.pem'
      )
    )
  ) {
    throw new Error('Required private key missing: yuma-license-private-key-DO-NOT-SHARE.pem');
  }
  fs.writeFileSync(path.join(baseDir, '双击打开授权管理后台.cmd'), adminRootLauncherCmd(), 'ascii');
  writeUtf8BomFile(path.join(baseDir, '授权后台使用说明-先读我.txt'), adminQuickStartReadme());
  writeUtf8BomFile(
    path.join(baseDir, '线上部署说明-公网授权服务.txt'),
    adminOnlineDeploymentReadme()
  );
  writeUtf8BomFile(path.join(baseDir, 'README-授权管理员必读.txt'), adminReadme());

  console.log(`[package:windows] compressing license admin package: ${zipPath}`);
  await zipDirectory(baseDir, zipPath);
  console.log(`[package:windows] license admin package: ${zipPath}`);
  return zipPath;
}

async function main() {
  const mode = (process.argv[2] || '').trim().toLowerCase();
  if (mode === 'app') {
    await packageApp((process.argv[3] || '').trim().toLowerCase());
    return;
  }
  if (mode === 'admin') {
    await packageLicenseAdmin();
    return;
  }
  throw new Error(
    'Usage: node scripts/package-windows-delivery.js <app customer|app internal|admin>'
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[package:windows] ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  copyThirdPartyNotices,
  appReadme,
  appInstallCmd,
  appInstallPs1,
  adminRootLauncherCmd,
  adminQuickStartReadme,
  adminOnlineDeploymentReadme,
  packageApp,
  packageLicenseAdmin,
  zipDirectory,
};

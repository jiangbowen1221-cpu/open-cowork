import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

function read(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

describe('graphical license admin launcher', () => {
  it('provides a one-click local launcher for the admin console', () => {
    const launcher = read('license-server/start-admin.js');
    const cmd = read('license-server/start-admin.cmd');
    const packageJson = read('package.json');

    expect(launcher).toContain('admin-runtime.json');
    expect(launcher).toContain('YUMA_LICENSE_ADMIN_TOKEN');
    expect(launcher).toContain('/admin?token=');
    expect(launcher).toContain('license-admin-keys-current');
    expect(launcher).toContain('fs.existsSync(ensureScript)');
    expect(cmd).toContain('"%NODE_EXE%" license-server\\start-admin.js');
    expect(cmd).toContain('resources\\node\\win32-x64\\node.exe');
    expect(packageJson).toContain('license-admin:gui');
  });

  it('lets the admin page accept a token from the launch URL', () => {
    const server = read('license-server/server.js');

    expect(server).toContain("new URLSearchParams(location.search).get('token')");
    expect(server).toContain("localStorage.setItem('licenseAdminToken'");
    expect(server).toContain('history.replaceState');
  });

  it('packages a root-level graphical admin launcher and beginner-friendly Chinese instructions', () => {
    const { adminRootLauncherCmd, adminQuickStartReadme, adminOnlineDeploymentReadme } =
      require('../scripts/package-windows-delivery.js');

    const rootCmd = adminRootLauncherCmd();
    const readme = adminQuickStartReadme();
    const onlineReadme = adminOnlineDeploymentReadme();

    expect(rootCmd).toContain('license-server\\start-admin.cmd');
    expect(rootCmd).not.toMatch(/[^\x00-\x7F]/);
    expect(readme).toContain('双击根目录里的“双击打开授权管理后台.cmd”');
    expect(readme).toContain('机器码');
    expect(readme).toContain('客户公司名');
    expect(readme).toContain('YUMA-LIC-v1');
    expect(readme).toContain('YUMA-ONL-');
    expect(readme).toContain('公网 HTTPS');
    expect(readme).toContain('yuma-license-private-key-DO-NOT-SHARE.pem');
    expect(onlineReadme).toContain('npm run build:win:customer:online -- https://license.example.com');
    expect(onlineReadme).toContain('https://license.example.com');
    expect(onlineReadme).toContain('远程停用');
    expect(onlineReadme).toContain('不要把 8787 端口裸露到公网 HTTP');
  });
});

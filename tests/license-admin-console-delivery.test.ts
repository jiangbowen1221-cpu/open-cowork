import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('license admin console delivery flow', () => {
  it('explains the customer licensing flow in the graphical admin page', () => {
    const server = readProjectFile('license-server/server.js');

    expect(server).toContain('客户交付三步');
    expect(server).toContain('客户机器码');
    expect(server).toContain('生成授权码');
    expect(server).toContain('复制给客户');
    expect(server).toContain('停用授权码或释放机器席位');
  });

  it('lets build output embed the online license server URL without editing source resources', () => {
    const afterPack = readProjectFile('scripts/after-pack.js');
    const packageJson = readProjectFile('package.json');

    expect(afterPack).toContain('YUMA_LICENSE_SERVER_URL_FOR_BUILD');
    expect(afterPack).toContain('yuma-license-server.json');
    expect(afterPack).toContain('serverUrl');
    expect(afterPack).toContain('yuma-license-disabled.flag');
    expect(packageJson).toContain('build:win:internal');
    expect(packageJson).toContain('build:win:customer');
    expect(packageJson).toContain('build:win:customer:online');
  });
});

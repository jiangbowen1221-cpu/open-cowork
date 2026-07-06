import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const licenseServicePath = path.join(
  process.cwd(),
  'src',
  'main',
  'license',
  'license-service.ts'
);

describe('license service packaging controls', () => {
  it('keeps customer packages licensed while allowing an explicit internal marker override', () => {
    const source = fs.readFileSync(licenseServicePath, 'utf8');

    expect(source).toContain("const LICENSE_DISABLED_MARKER = 'yuma-license-disabled.flag'");
    expect(source).toContain('!this.hasLicenseDisabledMarker()');
    expect(source).toContain("process.env.YUMA_AGENT_LICENSE_DISABLED !== '1'");
  });

  it('releases the online activation seat before deleting the local license', () => {
    const source = fs.readFileSync(licenseServicePath, 'utf8');

    expect(source).toContain("'/api/license/deactivate'");
    expect(source).toContain('releaseOnlineActivation');
  });
});

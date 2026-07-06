import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { normalizeServerUrl } = require('../scripts/build-windows-customer-online.js');

describe('online customer package build helper', () => {
  it('requires an explicit license server URL', () => {
    expect(() => normalizeServerUrl('')).toThrow(/Missing online license server URL/);
  });

  it('requires HTTPS for public customer license servers', () => {
    expect(() => normalizeServerUrl('http://license.example.com')).toThrow(/HTTPS/);
    expect(normalizeServerUrl('https://license.example.com/')).toBe('https://license.example.com');
  });

  it('allows localhost HTTP for smoke tests only', () => {
    expect(normalizeServerUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    expect(normalizeServerUrl('http://localhost:8787/')).toBe('http://localhost:8787');
  });

  it('exposes a package script for online-controlled customer builds', () => {
    const packageJson = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');

    expect(packageJson).toContain('build:win:customer:online');
    expect(packageJson).toContain('node scripts/build-windows-customer-online.js');
  });
});

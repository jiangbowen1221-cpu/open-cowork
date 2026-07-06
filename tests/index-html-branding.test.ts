import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('index.html branding', () => {
  it('uses a valid customer-facing document title', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<title>阿拉丁智能系统</title>');
    expect(html).not.toContain('?/title>');
    expect(html).not.toContain('椹');
  });
});

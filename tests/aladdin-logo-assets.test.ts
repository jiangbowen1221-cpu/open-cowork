import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

describe('Aladdin product artwork', () => {
  it('uses a native Aladdin vector mark instead of the historical embedded raster logo', () => {
    const logo = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/assets/logo.svg'),
      'utf8'
    );

    expect(logo).toContain('aria-label="阿拉丁智能系统"');
    expect(logo).not.toContain('data:image/png');
    expect(logo).toContain('aladdin-spark');
  });

  it('uses the Aladdin vector favicon in the desktop renderer', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

    expect(html).toContain('href="/favicon.svg"');
    expect(fs.existsSync(path.resolve(process.cwd(), 'public/favicon.svg'))).toBe(true);
  });
});

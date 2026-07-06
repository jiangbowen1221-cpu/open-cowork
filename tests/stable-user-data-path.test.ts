import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('stable user data path', () => {
  it('keeps the renamed app on the legacy yuma-agent data directory', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src/main/app-paths.ts'), 'utf8');

    expect(source).toContain("STABLE_USER_DATA_DIR_NAME = 'yuma-agent'");
    expect(source).toContain("app.setPath('userData'");
  });

  it('loads app-paths before the config store singleton in the main entry', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src/main/index.ts'), 'utf8');

    const appPathsIndex = source.indexOf("import './app-paths';");
    const configStoreIndex = source.indexOf("from './config/config-store'");

    expect(appPathsIndex).toBeGreaterThanOrEqual(0);
    expect(configStoreIndex).toBeGreaterThan(appPathsIndex);
  });
});

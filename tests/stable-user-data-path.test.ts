import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('stable user data path', () => {
  it('uses an Aladdin data directory and copies legacy data forward once', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src/main/app-paths.ts'), 'utf8');

    expect(source).toContain("STABLE_USER_DATA_DIR_NAME = 'aladdin-intelligent-system'");
    expect(source).toContain("LEGACY_USER_DATA_DIR_NAME = 'yuma-agent'");
    expect(source).toContain('fs.cpSync(legacyUserDataPath, stableUserDataPath');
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

import { app } from 'electron';
import fs from 'fs';
import path from 'path';

const STABLE_USER_DATA_DIR_NAME = 'aladdin-intelligent-system';
const LEGACY_USER_DATA_DIR_NAME = 'yuma-agent';

export function applyStableUserDataPath(): string {
  const smokeTestUserDataPath = process.argv.includes('--smoke-test')
    ? process.env.YUMA_AGENT_SMOKE_TEST_USER_DATA_DIR?.trim()
    : '';
  if (smokeTestUserDataPath) {
    const isolatedUserDataPath = path.resolve(smokeTestUserDataPath);
    fs.mkdirSync(isolatedUserDataPath, { recursive: true });
    app.setPath('userData', isolatedUserDataPath);
    return isolatedUserDataPath;
  }

  const appDataPath = app.getPath('appData');
  const stableUserDataPath = path.join(appDataPath, STABLE_USER_DATA_DIR_NAME);
  const legacyUserDataPath = path.join(appDataPath, LEGACY_USER_DATA_DIR_NAME);

  if (!fs.existsSync(stableUserDataPath) && fs.existsSync(legacyUserDataPath)) {
    fs.cpSync(legacyUserDataPath, stableUserDataPath, { recursive: true, errorOnExist: false });
  }

  if (app.getPath('userData') !== stableUserDataPath) {
    app.setPath('userData', stableUserDataPath);
  }
  return stableUserDataPath;
}

export const stableUserDataPath = applyStableUserDataPath();

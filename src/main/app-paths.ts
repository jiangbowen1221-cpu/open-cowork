import { app } from 'electron';
import path from 'path';

const STABLE_USER_DATA_DIR_NAME = 'yuma-agent';

export function applyStableUserDataPath(): string {
  const stableUserDataPath = path.join(app.getPath('appData'), STABLE_USER_DATA_DIR_NAME);
  if (app.getPath('userData') !== stableUserDataPath) {
    app.setPath('userData', stableUserDataPath);
  }
  return stableUserDataPath;
}

export const stableUserDataPath = applyStableUserDataPath();

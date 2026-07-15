import fs from 'node:fs';
import path from 'node:path';
import type { Skill } from '../../renderer/types';

type RuntimeCandidate = Pick<Skill, 'enabled' | 'runtimeStatus' | 'rootPath' | 'validation'>;

export function isSkillRunnable(skill: RuntimeCandidate): boolean {
  if (!skill.enabled || skill.runtimeStatus !== 'ready' || !skill.rootPath) return false;
  if (skill.validation?.errors.length) return false;
  return fs.existsSync(path.join(skill.rootPath, 'SKILL.md'));
}

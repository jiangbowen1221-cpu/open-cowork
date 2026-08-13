import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';

const deliverySkills = path.resolve('delivery/态势感知验收包/skills');

describe('delivered situation skills use Chinese display names', () => {
  it.each([
    ['all-domain-open-source-situation', '全域公开态势与民生应急'],
    ['unexpected-situation-response', '突发情况安全处置'],
    ['shift-handover-briefing', '早交班晚汇报'],
  ])('%s is ready and displayed as %s', (folder, displayName) => {
    const skill = inspectSkillDirectory(path.join(deliverySkills, folder), 'global');
    expect(skill.runtimeStatus).toBe('ready');
    expect(skill.displayName).toBe(displayName);
    expect(skill.applicationDisplayName).toContain(displayName);
  });
});

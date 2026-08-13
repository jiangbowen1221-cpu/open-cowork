import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const picker = fs.readFileSync(
  path.resolve('src/renderer/components/SkillMentionPicker.tsx'),
  'utf8'
);
const welcomeComposer = fs.readFileSync(
  path.resolve('src/renderer/components/TaskComposer.tsx'),
  'utf8'
);
const chatComposer = fs.readFileSync(path.resolve('src/renderer/components/ChatView.tsx'), 'utf8');

describe('skill @ picker UI', () => {
  it('loads only runnable skills and displays business-facing names', () => {
    expect(picker).toContain('window.electronAPI.skills');
    expect(picker).toContain('all.filter(isRunnable)');
    expect(picker).toContain('getBusinessSkillName(skill)');
    expect(picker).toContain('role="listbox"');
  });

  it('is available on both the welcome page and later conversation input', () => {
    expect(welcomeComposer).toContain('<SkillMentionPicker');
    expect(chatComposer).toContain('<SkillMentionPicker');
  });
});

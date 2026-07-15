import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const welcomeViewPath = path.resolve(process.cwd(), 'src/renderer/components/WelcomeView.tsx');
const composerPath = path.resolve(process.cwd(), 'src/renderer/components/TaskComposer.tsx');

describe('WelcomeView submit guards', () => {
  it('disables the submit button when there is no text, image, or file to send', () => {
    const source = fs.readFileSync(composerPath, 'utf8');

    expect(source).toContain(
      'const canSubmit = Boolean(props.value.trim() || files.length || images.length);'
    );
    expect(source).toContain('disabled={!canSubmit || submitting}');
  });

  it('only clears the composer after startSession returns a created session', () => {
    const source = fs.readFileSync(composerPath, 'utf8');

    expect(source).toContain('const accepted = await props.onSubmit');
    expect(source).toContain('if (accepted !== false)');
    expect(source).toContain('setImages([])');
    expect(source).toContain('setFiles([])');
    expect(source).toContain("props.onChange('')");
  });

  it('surfaces working-directory picker failures to the global notice toast', () => {
    const source = fs.readFileSync(welcomeViewPath, 'utf8');

    expect(source).toContain(
      'const setGlobalNotice = useAppStore((state) => state.setGlobalNotice);'
    );
    expect(source).toContain(
      'const result = await changeWorkingDir(undefined, workingDir || undefined);'
    );
    expect(source).toContain('选择工作文件夹失败');
  });
});

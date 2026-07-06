import { describe, expect, it } from 'vitest';
import {
  buildWorkflowPromptPrefix,
  classifyTaskKind,
  getWorkflowPolicy,
} from '../src/main/workflow/task-workflow';

describe('task workflow policy', () => {
  it('classifies CAD prompts from mechanical drawing and CAD artifact language', () => {
    expect(classifyTaskKind('画一个安装板 CAD，导出 step 和 dxf')).toBe('cad');
    expect(classifyTaskKind('generate a 3D bracket as STL and STEP')).toBe('cad');
  });

  it('classifies coding prompts from implementation and test language', () => {
    expect(classifyTaskKind('修改这个 React 组件并运行测试')).toBe('code');
    expect(classifyTaskKind('fix the TypeScript compile error')).toBe('code');
  });

  it('leaves ordinary chat as general', () => {
    expect(classifyTaskKind('解释一下这个系统能做什么')).toBe('general');
  });

  it('requires CAD file, check, preview, and one repair attempt', () => {
    expect(getWorkflowPolicy('cad')).toMatchObject({
      phases: ['plan', 'execute', 'verify', 'repair', 'complete'],
      requireGeneratedFile: true,
      requireValidation: true,
      requirePreview: true,
      maxRepairAttempts: 1,
    });
  });

  it('builds concrete workflow instructions for CAD', () => {
    const prefix = buildWorkflowPromptPrefix('cad');
    expect(prefix).toContain('plan');
    expect(prefix).toContain('execute');
    expect(prefix).toContain('verify');
    expect(prefix).toContain('repair');
    expect(prefix).toContain('CAD file');
    expect(prefix).toContain('preview');
  });
});

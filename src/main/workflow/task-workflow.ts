export type TaskKind = 'general' | 'cad' | 'code';
export type WorkflowPhase = 'plan' | 'execute' | 'verify' | 'repair' | 'complete';

export interface WorkflowPolicy {
  kind: TaskKind;
  phases: WorkflowPhase[];
  requireGeneratedFile: boolean;
  requireValidation: boolean;
  requirePreview: boolean;
  maxRepairAttempts: number;
}

const CAD_TERMS =
  /\b(cad|step|stp|stl|dxf|mechanical|drawing|bracket|plate|part|assembly)\b|机械制图|工程图|三维|二维|安装板|支架|零件|装配/i;
const CODE_TERMS =
  /\b(code|coding|typescript|javascript|react|electron|compile|implementation|component)\b|实现|修改|修复|测试|编译|代码|组件/i;

export function classifyTaskKind(prompt: string): TaskKind {
  if (CAD_TERMS.test(prompt)) {
    return 'cad';
  }
  if (CODE_TERMS.test(prompt)) {
    return 'code';
  }
  return 'general';
}

export function getWorkflowPolicy(kind: TaskKind): WorkflowPolicy {
  if (kind === 'cad') {
    return {
      kind,
      phases: ['plan', 'execute', 'verify', 'repair', 'complete'],
      requireGeneratedFile: true,
      requireValidation: true,
      requirePreview: true,
      maxRepairAttempts: 1,
    };
  }

  if (kind === 'code') {
    return {
      kind,
      phases: ['plan', 'execute', 'verify', 'repair', 'complete'],
      requireGeneratedFile: false,
      requireValidation: true,
      requirePreview: false,
      maxRepairAttempts: 1,
    };
  }

  return {
    kind,
    phases: ['execute', 'complete'],
    requireGeneratedFile: false,
    requireValidation: false,
    requirePreview: false,
    maxRepairAttempts: 0,
  };
}

export function buildWorkflowPromptPrefix(kind: TaskKind): string {
  const policy = getWorkflowPolicy(kind);
  if (policy.kind === 'general') {
    return '';
  }

  const cadRules =
    policy.kind === 'cad'
      ? [
          '- You must generate at least one real CAD file such as STEP/STP/STL/DXF.',
          '- You must run a validation/check command against the generated CAD file.',
          '- You must generate or export a preview image or otherwise create a visual preview artifact.',
          '- If validation or preview fails, repair once before final answer.',
        ].join('\n')
      : '';

  return [
    '<task_workflow>',
    `Task kind: ${policy.kind}`,
    'Required phases: plan -> execute -> verify -> repair -> complete.',
    'Before final answer, state generated artifacts and verification outcome.',
    cadRules,
    '</task_workflow>',
  ]
    .filter((section) => section.trim().length > 0)
    .join('\n');
}

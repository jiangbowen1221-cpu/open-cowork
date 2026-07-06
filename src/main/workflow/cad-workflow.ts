import type { Message, TraceStep } from '../../renderer/types';

export type CadWorkflowMissingGate = 'cad_file' | 'validation' | 'preview';

export interface CadWorkflowEvaluationInput {
  traceSteps: TraceStep[];
  messages: Message[];
}

export interface CadWorkflowEvaluation {
  passed: boolean;
  generatedFiles: string[];
  previewFiles: string[];
  hasValidation: boolean;
  missing: CadWorkflowMissingGate[];
  repairPrompt: string;
}

const CAD_FILE_RE = /(?:^|[\s"'`([:：])([^\s"'`()<>]+?\.(?:step|stp|stl|dxf))\b/gi;
const PREVIEW_FILE_RE = /(?:^|[\s"'`([:：])([^\s"'`()<>]+?\.(?:png|jpg|jpeg|webp|svg))\b/gi;
const VALIDATION_RE =
  /\b(validation passed|check ok|validated|validation ok|no errors?)\b|检查通过|校验通过/i;

function uniqueMatches(text: string, pattern: RegExp): string[] {
  const matches = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    const value = (match[1] ?? match[0])
      .trim()
      .replace(/^(?:created|generated|wrote|saved|exported)\s+/i, '')
      .replace(/[.,;:，。；：]+$/, '');
    if (value) {
      matches.add(value);
    }
  }
  return Array.from(matches);
}

function messageText(message: Message): string {
  return message.content
    .map((block) => {
      if (block.type === 'text') {
        return block.text;
      }
      if (block.type === 'tool_result') {
        return block.content;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export function evaluateCadWorkflow(input: CadWorkflowEvaluationInput): CadWorkflowEvaluation {
  const evidenceText = [
    ...input.traceSteps.map((step) =>
      [
        step.title,
        step.content,
        step.toolName,
        step.toolOutput,
        JSON.stringify(step.toolInput ?? {}),
      ]
        .filter(Boolean)
        .join('\n')
    ),
    ...input.messages.map(messageText),
  ].join('\n');

  const generatedFiles = uniqueMatches(evidenceText, CAD_FILE_RE);
  const previewFiles = uniqueMatches(evidenceText, PREVIEW_FILE_RE);
  const hasValidation = VALIDATION_RE.test(evidenceText);
  const missing: CadWorkflowMissingGate[] = [];

  if (generatedFiles.length === 0) {
    missing.push('cad_file');
  }
  if (!hasValidation) {
    missing.push('validation');
  }
  if (previewFiles.length === 0) {
    missing.push('preview');
  }

  const repairPrompt =
    missing.length === 0
      ? ''
      : [
          'The CAD workflow is not complete yet.',
          `Missing gates: ${missing.join(', ')}.`,
          'Repair once now: generate the missing CAD file/check/preview artifacts, run validation, and report exact paths.',
        ].join('\n');

  return {
    passed: missing.length === 0,
    generatedFiles,
    previewFiles,
    hasValidation,
    missing,
    repairPrompt,
  };
}

import { describe, expect, it } from 'vitest';
import { evaluateCadWorkflow } from '../src/main/workflow/cad-workflow';

describe('evaluateCadWorkflow', () => {
  it('passes when CAD file, validation, and preview evidence exist', () => {
    const result = evaluateCadWorkflow({
      traceSteps: [
        {
          id: '1',
          type: 'tool_call',
          status: 'completed',
          title: 'write step',
          toolOutput: 'created part.step',
          timestamp: 1,
        },
        {
          id: '2',
          type: 'tool_call',
          status: 'completed',
          title: 'check step',
          toolOutput: 'validation passed',
          timestamp: 2,
        },
        {
          id: '3',
          type: 'tool_call',
          status: 'completed',
          title: 'preview',
          toolOutput: 'preview.png',
          timestamp: 3,
        },
      ],
      messages: [],
    });

    expect(result.passed).toBe(true);
    expect(result.generatedFiles).toContain('part.step');
    expect(result.previewFiles).toContain('preview.png');
    expect(result.missing).toEqual([]);
  });

  it('requires repair when preview is missing', () => {
    const result = evaluateCadWorkflow({
      traceSteps: [
        {
          id: '1',
          type: 'tool_call',
          status: 'completed',
          title: 'write step',
          toolOutput: 'created bracket.stl',
          timestamp: 1,
        },
        {
          id: '2',
          type: 'tool_call',
          status: 'completed',
          title: 'check',
          toolOutput: 'check ok',
          timestamp: 2,
        },
      ],
      messages: [],
    });

    expect(result.passed).toBe(false);
    expect(result.missing).toContain('preview');
    expect(result.repairPrompt).toContain('preview');
  });

  it('extracts CAD evidence from assistant message text too', () => {
    const result = evaluateCadWorkflow({
      traceSteps: [],
      messages: [
        {
          id: 'm1',
          sessionId: 's1',
          role: 'assistant',
          timestamp: 1,
          content: [
            {
              type: 'text',
              text: 'Generated yuma_mounting_plate.dxf and yuma_mounting_plate_preview.svg. 校验通过。',
            },
          ],
        },
      ],
    });

    expect(result.passed).toBe(true);
    expect(result.generatedFiles).toContain('yuma_mounting_plate.dxf');
    expect(result.previewFiles).toContain('yuma_mounting_plate_preview.svg');
  });
});

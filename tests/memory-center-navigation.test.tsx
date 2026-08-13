import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryCenterNavButton } from '../src/renderer/components/memory/MemoryCenterNavButton';

describe('MemoryCenterNavButton', () => {
  it('renders an accessible primary navigation entry in the expanded sidebar', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterNavButton collapsed={false} active onOpen={vi.fn()} />
    );

    expect(html).toContain('记忆中心');
    expect(html).toContain('管理长期记忆与智能体成长');
    expect(html).toContain('aria-current="page"');
  });

  it('keeps an accessible name when the sidebar is collapsed', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterNavButton collapsed active={false} onOpen={vi.fn()} />
    );

    expect(html).toContain('aria-label="打开记忆中心"');
    expect(html).not.toContain('管理长期记忆与智能体成长');
  });
});

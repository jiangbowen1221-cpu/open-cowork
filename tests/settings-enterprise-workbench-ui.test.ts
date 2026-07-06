import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const settingsPanel = readFileSync(
  path.resolve(process.cwd(), 'src/renderer/components/SettingsPanel.tsx'),
  'utf8'
);
const settingsAlerts = readFileSync(
  path.resolve(process.cwd(), 'src/renderer/components/settings/SettingsAlerts.tsx'),
  'utf8'
);

describe('enterprise workbench settings UI', () => {
  it('keeps the settings tab rail scrollable when many entries are present', () => {
    expect(settingsPanel).toContain('overflow-y-auto');
    expect(settingsPanel).toContain('settings-tab-rail');
  });

  it('removes the report template center from settings navigation', () => {
    expect(settingsPanel).not.toContain("id: 'templates' as TabId");
    expect(settingsPanel).not.toContain('SettingsReportTemplates');
    expect(settingsPanel).not.toContain('模板中心');
  });

  it('keeps smart alerts and exposes multiple incident scenarios', () => {
    expect(settingsPanel).toContain("id: 'alerts' as TabId");
    expect(settingsAlerts).toContain('ALERT_SCENARIOS');
    expect(settingsAlerts).toContain('模拟支付链路告警');
    expect(settingsAlerts).toContain('模拟数据缺失告警');
    expect(settingsAlerts).toContain('模拟安全风险告警');
  });
});

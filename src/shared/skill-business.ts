export interface BusinessSkillIdentity {
  name: string;
  displayName?: string;
  applicationDisplayName?: string;
  category?: string;
}

const categoryLabels: Record<string, string> = {
  office: '办公',
  finance: '财务',
  testing: '测试',
  test: '测试',
  'product-management': '产品',
  product: '产品',
  documents: '文档',
  'data-analysis': '数据分析',
  operations: '运营',
  marketing: '市场',
  sales: '销售',
  hr: '人力资源',
  legal: '法务',
  research: '研究',
};

export function getBusinessSkillCategory(category?: string): string {
  return categoryLabels[(category || '').toLowerCase()] || category || '其他专项';
}

export function getBusinessSkillName(skill: BusinessSkillIdentity): string {
  const applicationName = skill.applicationDisplayName?.trim();
  if (applicationName) return applicationName;
  const configured = skill.displayName?.trim();
  if (configured) return configured;
  return '未命名专项能力';
}

export function localizeBusinessSkillText(value: string, skill: BusinessSkillIdentity): string {
  const label = getBusinessSkillName(skill);
  const technicalNames = [skill.displayName, skill.name]
    .filter((name): name is string => Boolean(name?.trim()))
    .filter((name) => name !== label && !label.includes(name));
  const capabilitySuffixes = ['电子签名', '智能体', '助手', '专项能力', '技能', '工具', '系统'];
  return technicalNames.reduce((text, name) => {
    let localized = text;
    for (const suffix of capabilitySuffixes) {
      if (label.includes(suffix)) localized = localized.split(`${name}${suffix}`).join(label);
    }
    return localized.split(name).join(label);
  }, value);
}

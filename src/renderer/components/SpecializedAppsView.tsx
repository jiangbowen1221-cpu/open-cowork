import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, Check, Search, Sparkles } from 'lucide-react';
import { useAppStore } from '../store';
import { useIPC } from '../hooks/useIPC';
import type { Skill, SkillApplicationGuide } from '../types';
import { getInitialSessionTitle } from '../../shared/session-title';
import {
  getBusinessSkillCategory as businessCategory,
  getBusinessSkillName as businessName,
  localizeBusinessSkillText,
} from '../../shared/skill-business';
import { TaskComposer } from './TaskComposer';

function guideFor(skill: Skill): SkillApplicationGuide {
  const original = skill.applicationGuide || {
    summary: businessName(skill),
    howToUse: `在下方任务输入区说明你想用${businessName(skill)}完成的工作，补充业务背景和相关资料，然后点击“开始专项任务”。`,
    canDo: [],
    requiredInputs: [],
    outputs: [],
    steps: [],
    examples: [],
    starterPrompt: `请说明你想用${businessName(skill)}完成什么工作。`,
  };
  const localize = (value: string) => localizeBusinessSkillText(value, skill);
  return {
    ...original,
    summary: localize(original.summary),
    howToUse: localize(original.howToUse),
    canDo: original.canDo.map(localize),
    requiredInputs: original.requiredInputs.map(localize),
    outputs: original.outputs.map(localize),
    steps: original.steps.map(localize),
    examples: original.examples.map((example) => ({
      title: localize(example.title),
      prompt: localize(example.prompt),
    })),
    starterPrompt: localize(original.starterPrompt),
  };
}

function InfoList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-text-primary">{title}</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm leading-6 text-text-secondary">
            <Check className="mt-1 h-4 w-4 shrink-0 text-accent" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SpecializedAppsView() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('全部专项');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const detailRef = useRef<HTMLElement>(null);
  const setMainView = useAppStore((state) => state.setMainView);
  const workingDir = useAppStore((state) => state.workingDir);
  const changedAt = useAppStore((state) => state.skillsStorageChangedAt);
  const { startSession } = useIPC();

  useEffect(() => {
    let active = true;
    const load = async () => {
      const all = window.electronAPI ? await window.electronAPI.skills.getAll() : [];
      if (active)
        setSkills(
          all.filter(
            (skill) => skill.enabled && skill.runtimeStatus === 'ready' && Boolean(skill.rootPath)
          )
        );
    };
    void load();
    return () => {
      active = false;
    };
  }, [changedAt]);

  const categories = useMemo(
    () => [
      '全部专项',
      ...Array.from(new Set(skills.map((skill) => businessCategory(skill.category)))).sort((a, b) =>
        a.localeCompare(b, 'zh-CN')
      ),
    ],
    [skills]
  );
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return skills.filter((skill) => {
      const matchesCategory =
        category === '全部专项' || businessCategory(skill.category) === category;
      const text =
        `${businessName(skill)} ${skill.name} ${skill.description || ''} ${businessCategory(skill.category)}`.toLowerCase();
      return matchesCategory && (!normalized || text.includes(normalized));
    });
  }, [skills, query, category]);

  useEffect(() => {
    if (!filtered.some((skill) => skill.id === selectedId)) setSelectedId(filtered[0]?.id || null);
  }, [filtered, selectedId]);

  useEffect(() => {
    detailRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [selectedId]);

  const selected = filtered.find((skill) => skill.id === selectedId) || null;
  const guide = selected ? guideFor(selected) : null;
  const hasInfo = Boolean(
    guide && (guide.canDo.length || guide.requiredInputs.length || guide.outputs.length)
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b border-border-subtle px-5 py-4 md:px-7">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setMainView('welcome')}
            className="inline-flex items-center gap-2 text-sm text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft className="h-4 w-4" />
            返回通用对话
          </button>
          <div className="h-5 w-px bg-border-muted" />
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-5 w-5 text-accent" />
            <h1 className="text-xl font-semibold text-text-primary">专项应用</h1>
            <span className="text-sm text-text-muted">选择能力，阅读教程后开始工作</span>
          </div>
          <label className="relative ml-auto w-full md:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索你要完成的工作"
              className="w-full rounded-xl border border-border-muted bg-background py-2.5 pl-10 pr-3 text-sm text-text-primary outline-none focus:border-accent"
            />
          </label>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[160px_290px_minmax(0,1fr)]">
        <nav className="hidden overflow-y-auto border-r border-border-subtle p-4 xl:block">
          <p className="mb-2 px-2 text-xs font-medium text-text-muted">工作分类</p>
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-sm ${category === item ? 'bg-accent-muted text-accent' : 'text-text-secondary hover:bg-surface-hover'}`}
            >
              {item}
            </button>
          ))}
        </nav>

        <aside className="min-h-0 overflow-y-auto border-r border-border-subtle p-4">
          <div className="mb-3 flex gap-2 overflow-x-auto xl:hidden">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs ${category === item ? 'bg-accent text-white' : 'bg-surface-muted text-text-secondary'}`}
              >
                {item}
              </button>
            ))}
          </div>
          <p className="mb-3 text-xs text-text-muted">找到 {filtered.length} 个专项能力</p>
          <div className="space-y-2">
            {filtered.map((skill) => (
              <button
                key={skill.id}
                type="button"
                onClick={() => {
                  setSelectedId(skill.id);
                  setPrompt('');
                }}
                className={`w-full rounded-xl border p-3 text-left transition ${selected?.id === skill.id ? 'border-accent/40 bg-accent-muted' : 'border-border-subtle bg-background hover:bg-surface-hover'}`}
              >
                <strong className="block truncate text-sm text-text-primary">
                  {businessName(skill)}
                </strong>
                <span className="mt-1 line-clamp-2 block text-xs leading-5 text-text-muted">
                  {guideFor(skill).summary}
                </span>
              </button>
            ))}
          </div>
          {filtered.length === 0 && (
            <div className="py-16 text-center text-sm text-text-muted">
              没有找到匹配的专项能力
              <br />
              试试更换关键词或分类
            </div>
          )}
        </aside>

        <main ref={detailRef} className="min-h-0 overflow-y-auto px-5 py-5 md:px-7">
          {selected && guide ? (
            <div className="mx-auto max-w-4xl space-y-6 pb-8">
              <div className="rounded-2xl border border-border-subtle bg-surface-muted/50 p-5">
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-muted text-accent">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-xs text-text-muted">{businessCategory(selected.category)}</p>
                    <h2 className="text-2xl font-semibold text-text-primary">
                      {businessName(selected)}
                    </h2>
                  </div>
                </div>
                <p className="leading-7 text-text-secondary">{guide.summary}</p>
              </div>
              <section className="rounded-2xl border border-accent/20 bg-accent-muted/40 p-5">
                <h3 className="mb-3 text-sm font-semibold text-text-primary">怎么使用这个智能体</h3>
                <p className="text-sm leading-7 text-text-secondary">{guide.howToUse}</p>
              </section>
              {hasInfo && (
                <div className="grid gap-6 rounded-2xl border border-border-subtle bg-background p-5 md:grid-cols-3">
                  <InfoList title="能帮你做什么" items={guide.canDo} />
                  <InfoList title="需要准备" items={guide.requiredInputs} />
                  <InfoList title="会交付什么" items={guide.outputs} />
                </div>
              )}
              {guide.steps.length > 0 && (
                <section className="rounded-2xl border border-border-subtle bg-background p-5">
                  <h3 className="mb-4 text-sm font-semibold text-text-primary">使用步骤</h3>
                  <ol
                    className="grid gap-3"
                    style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}
                  >
                    {guide.steps.map((step, index) => (
                      <li
                        key={`${index}-${step}`}
                        className="rounded-xl bg-surface-muted p-3 text-sm leading-6 text-text-secondary"
                      >
                        <span className="mb-2 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs text-white">
                          {index + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {guide.examples.length > 0 && (
                <section>
                  <h3 className="mb-3 text-sm font-semibold text-text-primary">试试这样问</h3>
                  <div
                    className="grid gap-3"
                    style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
                  >
                    {guide.examples.map((example, index) => (
                      <button
                        key={`${index}-${example.prompt}`}
                        type="button"
                        onClick={() => setPrompt(example.prompt)}
                        className="rounded-xl border border-border-muted bg-background p-4 text-left hover:border-accent/40 hover:bg-accent-muted"
                      >
                        <strong className="block text-sm text-text-primary">{example.title}</strong>
                        <span className="mt-2 line-clamp-3 block text-xs leading-5 text-text-muted">
                          {example.prompt}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <section>
                <h3 className="mb-3 text-sm font-semibold text-text-primary">资料附件和任务输入</h3>
                <TaskComposer
                  value={prompt}
                  onChange={setPrompt}
                  placeholder={guide.starterPrompt}
                  submitLabel="开始专项任务"
                  workingDir={workingDir}
                  onSubmit={async ({ prompt: text, contentBlocks, firstFileName }) =>
                    Boolean(
                      await startSession(
                        getInitialSessionTitle(text, firstFileName) || businessName(selected),
                        contentBlocks,
                        workingDir || undefined,
                        {
                          specializedSkillId: selected.id,
                          specializedSkill: {
                            id: selected.id,
                            name: selected.name,
                            displayName: businessName(selected),
                          },
                        }
                      )
                    )
                  }
                />
              </section>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-text-muted">
              请选择一个专项能力
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

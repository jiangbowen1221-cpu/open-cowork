import { useEffect, useMemo, useState } from 'react';
import { Search, Wrench } from 'lucide-react';
import type { Skill } from '../types';
import { getBusinessSkillCategory, getBusinessSkillName } from '../../shared/skill-business';

type Mention = { start: number; end: number; query: string };

function findActiveMention(value: string): Mention | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(value);
  if (!match || match.index === undefined) return null;
  return { start: match.index + match[1].length, end: value.length, query: match[2] || '' };
}

function isRunnable(skill: Skill): boolean {
  return skill.enabled && skill.runtimeStatus === 'ready' && Boolean(skill.rootPath);
}

export function SkillMentionPicker({
  value,
  onChange,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(false);
  const mention = findActiveMention(value);

  useEffect(() => {
    if (!mention || skills.length > 0 || loading || !window.electronAPI) return;
    let disposed = false;
    setLoading(true);
    void window.electronAPI.skills
      .getAll()
      .then((all) => {
        if (!disposed) setSkills(all.filter(isRunnable));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [loading, mention, skills.length]);

  const filtered = useMemo(() => {
    if (!mention) return [];
    const query = mention.query.toLowerCase();
    return skills
      .filter((skill) => {
        const searchable = [
          getBusinessSkillName(skill),
          skill.displayName,
          skill.name,
          ...(skill.aliases || []),
          skill.description,
          getBusinessSkillCategory(skill.category),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return !query || searchable.includes(query);
      })
      .sort((left, right) =>
        getBusinessSkillName(left).localeCompare(getBusinessSkillName(right), 'zh-CN')
      )
      .slice(0, 8);
  }, [mention, skills]);

  if (!mention) return null;

  const choose = (skill: Skill) => {
    const chosenName = getBusinessSkillName(skill);
    onChange(`${value.slice(0, mention.start)}@${chosenName} ${value.slice(mention.end)}`);
  };

  return (
    <div
      className={`absolute z-30 w-full overflow-hidden rounded-xl border border-border bg-background shadow-xl ${className}`}
      role="listbox"
      aria-label="可选择的技能"
    >
      <div className="flex items-center gap-2 border-b border-border-muted bg-surface-muted px-3 py-2 text-xs text-text-muted">
        <Search className="h-3.5 w-3.5" />
        <span>{mention.query ? `搜索“${mention.query}”` : '选择技能'}</span>
      </div>
      {loading ? (
        <p className="px-3 py-3 text-sm text-text-muted">正在读取技能列表…</p>
      ) : filtered.length ? (
        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.map((skill) => {
            const name = getBusinessSkillName(skill);
            return (
              <button
                key={skill.id}
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(skill)}
                className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition hover:bg-accent-muted"
              >
                <span className="mt-0.5 rounded-lg bg-accent-muted p-1.5 text-accent">
                  <Wrench className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-text-primary">
                    {name}
                  </span>
                  <span className="block truncate text-xs text-text-muted">
                    {skill.description || getBusinessSkillCategory(skill.category)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="px-3 py-3 text-sm text-text-muted">
          没有找到可用技能。请先到“设置 → 技能”确认技能已启用。
        </p>
      )}
    </div>
  );
}

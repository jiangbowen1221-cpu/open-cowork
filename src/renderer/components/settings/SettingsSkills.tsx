import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle,
  Package,
  Power,
  PowerOff,
  Trash2,
  Plus,
  Loader2,
  FolderOpen,
  Globe,
  RefreshCw,
  X,
  Pencil,
  Save,
} from 'lucide-react';
import type {
  Skill,
  SkillPromptDocument,
  SkillResource,
  SkillResourceDocument,
  PluginCatalogItemV2,
  InstalledPlugin,
  PluginComponentKind,
} from '../../types';
import { useAppStore } from '../../store';
import { SettingsContentSection } from './shared';
import type { LocalizedBanner } from './shared';

const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

export function SettingsSkills({ isActive }: { isActive: boolean }) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const skillsStorageChangedAt = useAppStore((state) => state.skillsStorageChangedAt);
  const skillsStorageChangeEvent = useAppStore((state) => state.skillsStorageChangeEvent);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [storagePath, setStoragePath] = useState('');
  const [installUrl, setInstallUrl] = useState('');
  const [installUrlName, setInstallUrlName] = useState('');
  const [installUrlCategory, setInstallUrlCategory] = useState('');
  const [sopSkillName, setSopSkillName] = useState('');
  const [sopSkillDescription, setSopSkillDescription] = useState('');
  const [sopSkillCategory, setSopSkillCategory] = useState('');
  const [sopSkillText, setSopSkillText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('全部分类');
  const [plugins, setPlugins] = useState<PluginCatalogItemV2[]>([]);
  const [installedPluginsByKey, setInstalledPluginsByKey] = useState<
    Record<string, InstalledPlugin>
  >({});
  const [isLoading, setIsLoading] = useState(false);
  const [isUrlInstalling, setIsUrlInstalling] = useState(false);
  const [isSopCreating, setIsSopCreating] = useState(false);
  const [isPluginLoading, setIsPluginLoading] = useState(false);
  const [isPluginModalOpen, setIsPluginModalOpen] = useState(false);
  const [pluginActionKey, setPluginActionKey] = useState<string | null>(null);
  const [pluginToastMessage, setPluginToastMessage] = useState('');
  const [editingPrompt, setEditingPrompt] = useState<SkillPromptDocument | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [selectedResource, setSelectedResource] = useState<SkillResourceDocument | null>(null);
  const [isPromptSaving, setIsPromptSaving] = useState(false);
  const [error, setError] = useState<LocalizedBanner | null>(null);
  const [success, setSuccess] = useState<LocalizedBanner | null>(null);
  const pluginToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const componentOrder: PluginComponentKind[] = ['skills', 'commands', 'agents', 'hooks', 'mcp'];

  function normalizePluginLookupKey(value: string | undefined): string {
    if (!value) {
      return '';
    }
    return value
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function getCatalogLookupKeys(plugin: PluginCatalogItemV2): string[] {
    const keys = new Set<string>();
    const addKey = (value: string | undefined) => {
      if (!value) {
        return;
      }
      const trimmed = value.trim();
      if (!trimmed) {
        return;
      }
      keys.add(trimmed);
      keys.add(trimmed.toLowerCase());
      const normalized = normalizePluginLookupKey(trimmed);
      if (normalized) {
        keys.add(normalized);
      }
    };

    addKey(plugin.name);
    addKey(plugin.pluginId);

    const marketplaceId = plugin.pluginId?.split('@')[0];
    addKey(marketplaceId);

    return [...keys];
  }

  useEffect(() => {
    if (!skillsStorageChangeEvent) {
      return;
    }
    if (skillsStorageChangeEvent.reason === 'fallback') {
      setError({ text: t('skills.storagePathFallback') });
      return;
    }
    if (skillsStorageChangeEvent.reason === 'watcher_error') {
      setError({
        text: t('skills.storageWatcherError', {
          message: skillsStorageChangeEvent.message || '',
        }),
      });
    }
  }, [skillsStorageChangeEvent, t]);

  function showPluginInstallToast(message: string) {
    setPluginToastMessage(message);
    if (pluginToastTimerRef.current) {
      clearTimeout(pluginToastTimerRef.current);
    }
    pluginToastTimerRef.current = setTimeout(() => {
      setPluginToastMessage('');
      pluginToastTimerRef.current = null;
    }, 5000);
  }

  const loadSkills = useCallback(async (silent = false) => {
    try {
      const [skillsResult, storagePathResult] = await Promise.allSettled([
        window.electronAPI.skills.getAll(),
        window.electronAPI.skills.getStoragePath(),
      ]);
      const errors: string[] = [];

      if (skillsResult.status === 'fulfilled') {
        setSkills(skillsResult.value || []);
      } else {
        errors.push(
          skillsResult.reason instanceof Error
            ? skillsResult.reason.message
            : tRef.current('skills.failedToLoad')
        );
      }
      if (storagePathResult.status === 'fulfilled') {
        setStoragePath(storagePathResult.value || '');
      } else {
        errors.push(
          storagePathResult.reason instanceof Error
            ? storagePathResult.reason.message
            : tRef.current('skills.storagePathUnavailable')
        );
      }

      if (errors.length > 0) {
        throw new Error(errors.join(' | '));
      }

      if (!silent) {
        setError(null);
      }
    } catch (err) {
      console.error('Failed to load skills:', err);
      if (!silent) {
        setError({
          text:
            err instanceof Error && err.message
              ? `${tRef.current('skills.failedToLoad')}: ${err.message}`
              : tRef.current('skills.failedToLoad'),
        });
      }
    }
  }, []);

  useEffect(() => {
    if (!isElectron || !isActive) {
      return () => {
        if (pluginToastTimerRef.current) {
          clearTimeout(pluginToastTimerRef.current);
        }
      };
    }

    void loadSkills();

    return () => {
      if (pluginToastTimerRef.current) {
        clearTimeout(pluginToastTimerRef.current);
      }
    };
  }, [isActive, loadSkills]);

  useEffect(() => {
    if (isElectron && isActive && skillsStorageChangedAt > 0) {
      void loadSkills(true);
    }
  }, [isActive, loadSkills, skillsStorageChangedAt]);

  async function loadPlugins() {
    try {
      setIsPluginLoading(true);
      const [catalog, installed] = await Promise.all([
        window.electronAPI.plugins.listCatalog({ installableOnly: false }),
        window.electronAPI.plugins.listInstalled(),
      ]);
      setPlugins(catalog || []);
      const nextInstalledByKey: Record<string, InstalledPlugin> = {};
      const addLookupKey = (key: string, plugin: InstalledPlugin) => {
        if (!key || nextInstalledByKey[key]) {
          return;
        }
        nextInstalledByKey[key] = plugin;
      };
      for (const plugin of installed || []) {
        const candidates = [
          plugin.name,
          plugin.name?.toLowerCase(),
          normalizePluginLookupKey(plugin.name),
          plugin.pluginId,
          plugin.pluginId?.toLowerCase(),
          normalizePluginLookupKey(plugin.pluginId),
        ].filter((value): value is string => Boolean(value));
        for (const key of candidates) {
          addLookupKey(key, plugin);
        }
      }
      setInstalledPluginsByKey(nextInstalledByKey);
      setError(null);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.pluginInstallFailed') });
    } finally {
      setIsPluginLoading(false);
    }
  }

  async function handleBrowsePlugins() {
    setIsPluginModalOpen(true);
    await loadPlugins();
  }

  async function handleInstall() {
    try {
      const folderPath = await window.electronAPI.invoke<string | null>({
        type: 'folder.select',
        payload: {},
      });
      if (!folderPath) return;

      setIsLoading(true);
      const validation = await window.electronAPI.skills.validate(folderPath);

      if (!validation.valid) {
        setError({ text: `Invalid skill folder: ${validation.errors.join(', ')}` });
        return;
      }

      const result = await window.electronAPI.skills.install(folderPath);
      if (result.success) {
        await loadSkills();
        setError(null);
        setSuccess(null);
      }
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.failedToInstall') });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleInstallFromUrl() {
    const url = installUrl.trim();
    if (!url) {
      setError({ text: '请先粘贴 GitHub、网页或 SKILL.md 链接。' });
      return;
    }

    setIsUrlInstalling(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await window.electronAPI.skills.installFromUrl({
        url,
        name: installUrlName.trim() || undefined,
        category: installUrlCategory.trim() || undefined,
      });
      await loadSkills();
      setInstallUrl('');
      setInstallUrlName('');
      setInstallUrlCategory('');
      setSuccess({
        text: `${result.message}。技能页已更新，可在自定义技能中查看。`,
      });
      setTimeout(() => setSuccess(null), 5000);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : '从链接安装技能失败' });
    } finally {
      setIsUrlInstalling(false);
    }
  }

  async function handleCreateSopSkill() {
    const name = sopSkillName.trim();
    const sourceText = sopSkillText.trim();
    if (!name) {
      setError({ text: '请给这个 SOP 技能起一个名字。' });
      return;
    }
    if (sourceText.length < 20) {
      setError({ text: 'SOP 内容太短，请补充可执行的步骤或规则。' });
      return;
    }

    setIsSopCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await window.electronAPI.skills.createFromText({
        name,
        description: sopSkillDescription.trim() || undefined,
        category: sopSkillCategory.trim() || undefined,
        sourceText,
      });
      await loadSkills();
      setSopSkillName('');
      setSopSkillDescription('');
      setSopSkillCategory('');
      setSopSkillText('');
      setSuccess({
        text: `${result.message}。技能页已更新，下次对话可直接调用。`,
      });
      setTimeout(() => setSuccess(null), 5000);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : '生成 SOP 技能失败' });
    } finally {
      setIsSopCreating(false);
    }
  }

  async function handleSelectStoragePath() {
    try {
      const folderPath = await window.electronAPI.invoke<string | null>({
        type: 'folder.select',
        payload: {},
      });
      if (!folderPath) return;

      setIsLoading(true);
      const result = await window.electronAPI.skills.setStoragePath(folderPath, true);
      if (result.success) {
        setStoragePath(result.path);
        await loadSkills(true);
        setError(null);
        setSuccess({
          text: t('skills.storagePathUpdated', {
            migrated: result.migratedCount,
            skipped: result.skippedCount,
          }),
        });
        setTimeout(() => setSuccess(null), 5000);
      }
    } catch (err) {
      setError({
        text: err instanceof Error ? err.message : t('skills.storagePathUpdateFailed'),
      });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleOpenStoragePath() {
    setIsLoading(true);
    try {
      const result = await window.electronAPI.skills.openStoragePath();
      if (!result.success) {
        setError({ text: result.error || t('skills.storagePathOpenFailed') });
        return;
      }
      setStoragePath(result.path);
      setError(null);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.storagePathOpenFailed') });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRefreshSkills() {
    setIsLoading(true);
    try {
      await loadSkills();
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDelete(skillId: string, skillName: string) {
    if (!confirm(t('skills.deleteSkill', { name: skillName }))) return;

    setIsLoading(true);
    try {
      await window.electronAPI.skills.delete(skillId);
      await loadSkills();
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.failedToDelete') });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleToggleEnabled(skill: Skill) {
    setIsLoading(true);
    try {
      await window.electronAPI.skills.setEnabled(skill.id, !skill.enabled);
      await loadSkills();
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.failedToToggle') });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleEditPrompt(skill: Skill) {
    setIsPromptSaving(true);
    setError(null);
    try {
      const promptDoc = await window.electronAPI.skills.readPrompt(skill.id);
      setEditingPrompt(promptDoc);
      setEditingContent(promptDoc.content);
      setSelectedResource(null);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : '无法读取技能提示词' });
    } finally {
      setIsPromptSaving(false);
    }
  }

  async function handleSelectResource(resource: SkillResource) {
    if (!editingPrompt) {
      return;
    }
    setIsPromptSaving(true);
    setError(null);
    try {
      const document = await window.electronAPI.skills.readResource(
        editingPrompt.skillId,
        resource.relativePath
      );
      setSelectedResource(document);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : '无法读取技能资源文件' });
    } finally {
      setIsPromptSaving(false);
    }
  }

  function closeSkillDetail() {
    setEditingPrompt(null);
    setSelectedResource(null);
  }

  async function handleSavePrompt() {
    if (!editingPrompt) {
      return;
    }
    setIsPromptSaving(true);
    setError(null);
    try {
      const updated = await window.electronAPI.skills.updatePrompt(
        editingPrompt.skillId,
        editingContent
      );
      setEditingPrompt(updated);
      setEditingContent(updated.content);
      setSuccess({ text: '技能提示词已保存，下一次调用技能会使用新提示词。' });
      await loadSkills(true);
      setTimeout(() => setSuccess(null), 3500);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : '保存技能提示词失败' });
    } finally {
      setIsPromptSaving(false);
    }
  }

  async function handleInstallPlugin(plugin: PluginCatalogItemV2) {
    const installTarget = plugin.pluginId ?? plugin.name;
    setPluginActionKey(`install:${installTarget}`);
    setError(null);
    setSuccess(null);
    try {
      const result = await window.electronAPI.plugins.install(installTarget);
      await loadSkills();
      await loadPlugins();
      const message = t('skills.pluginInstallSuccess', { name: result.plugin.name });
      setSuccess({ text: message });
      showPluginInstallToast(message);
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.pluginInstallFailed') });
    } finally {
      setPluginActionKey(null);
    }
  }

  async function handleSetPluginEnabled(plugin: InstalledPlugin, enabled: boolean) {
    setPluginActionKey(`enabled:${plugin.pluginId}`);
    setError(null);
    try {
      await window.electronAPI.plugins.setEnabled(plugin.pluginId, enabled);
      await loadPlugins();
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.pluginInstallFailed') });
    } finally {
      setPluginActionKey(null);
    }
  }

  async function handleSetComponentEnabled(
    plugin: InstalledPlugin,
    component: PluginComponentKind,
    enabled: boolean
  ) {
    setPluginActionKey(`component:${plugin.pluginId}:${component}`);
    setError(null);
    try {
      await window.electronAPI.plugins.setComponentEnabled(plugin.pluginId, component, enabled);
      await loadPlugins();
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.pluginInstallFailed') });
    } finally {
      setPluginActionKey(null);
    }
  }

  async function handleUninstallPlugin(plugin: InstalledPlugin) {
    if (!confirm(t('skills.pluginUninstall', { name: plugin.name }))) {
      return;
    }

    setPluginActionKey(`uninstall:${plugin.pluginId}`);
    setError(null);
    try {
      await window.electronAPI.plugins.uninstall(plugin.pluginId);
      await loadPlugins();
      showPluginInstallToast(t('skills.pluginUninstalled', { name: plugin.name }));
    } catch (err) {
      setError({ text: err instanceof Error ? err.message : t('skills.pluginInstallFailed') });
    } finally {
      setPluginActionKey(null);
    }
  }

  const getCategory = (skill: Skill) => skill.category?.trim() || '未分类';
  const skillCategories = Array.from(new Set(skills.map(getCategory))).sort((a, b) =>
    a.localeCompare(b, 'zh-CN')
  );
  const matchesCategory = (skill: Skill) =>
    categoryFilter === '全部分类' || getCategory(skill) === categoryFilter;
  const builtinSkills = skills.filter((s) => s.type === 'builtin' && matchesCategory(s));
  const customSkills = skills.filter((s) => s.type !== 'builtin' && matchesCategory(s));

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-error/10 text-error text-sm">
          <AlertCircle className="w-4 h-4" />
          {error.key ? t(error.key) : error.text}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-success/10 text-success text-sm">
          <CheckCircle className="w-4 h-4" />
          {success.key ? t(success.key) : success.text}
        </div>
      )}

      <SettingsContentSection
        title={t('skills.storagePathTitle')}
        description={t('skills.storagePathHint')}
      >
        <div className="text-xs text-text-muted break-all">
          {storagePath || t('skills.storagePathUnavailable')}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <button
            onClick={handleSelectStoragePath}
            disabled={isLoading}
            className="w-full py-2.5 px-3 rounded-lg border border-border hover:border-accent hover:bg-accent/5 transition-all flex items-center justify-center gap-2 text-text-secondary hover:text-accent disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4" />
            {t('skills.selectStoragePath')}
          </button>
          <button
            onClick={handleOpenStoragePath}
            disabled={isLoading}
            className="w-full py-2.5 px-3 rounded-lg border border-border hover:border-accent hover:bg-accent/5 transition-all flex items-center justify-center gap-2 text-text-secondary hover:text-accent disabled:opacity-50"
          >
            <Globe className="w-4 h-4" />
            {t('skills.openStoragePath')}
          </button>
          <button
            onClick={handleRefreshSkills}
            disabled={isLoading}
            className="w-full py-2.5 px-3 rounded-lg border border-border hover:border-accent hover:bg-accent/5 transition-all flex items-center justify-center gap-2 text-text-secondary hover:text-accent disabled:opacity-50"
          >
            <RefreshCw className="w-4 h-4" />
            {t('skills.refreshSkills')}
          </button>
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="客户技能安装"
        description="客户只需要粘贴 GitHub、网页或 SKILL.md 链接，系统会自动安装并刷新技能列表。"
      >
        <div className="space-y-3">
          <input
            value={installUrl}
            onChange={(event) => setInstallUrl(event.target.value)}
            placeholder="粘贴 GitHub 仓库、技能目录、网页或 SKILL.md 链接"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <input
            value={installUrlName}
            onChange={(event) => setInstallUrlName(event.target.value)}
            placeholder="可选：给网页生成的技能起名，例如：运维日报检查技能"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <input
            value={installUrlCategory}
            onChange={(event) => setInstallUrlCategory(event.target.value)}
            placeholder="分类，例如：文档类 / 运维类 / 应急处置"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <button
            onClick={handleInstallFromUrl}
            disabled={isLoading || isUrlInstalling || isSopCreating}
            className="w-full py-2.5 px-3 rounded-lg bg-accent text-white hover:bg-accent-hover transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isUrlInstalling ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Globe className="w-4 h-4" />
            )}
            从链接安装技能
          </button>
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="SOP 生成技能"
        description="把日常工作流程、专家经验或固定操作规程粘贴进来，一键封装成下次可调用的技能。"
      >
        <div className="space-y-3">
          <input
            value={sopSkillName}
            onChange={(event) => setSopSkillName(event.target.value)}
            placeholder="技能名称，例如：故障复盘报告技能"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <input
            value={sopSkillDescription}
            onChange={(event) => setSopSkillDescription(event.target.value)}
            placeholder="可选：技能说明，例如：根据故障过程生成复盘报告"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <input
            value={sopSkillCategory}
            onChange={(event) => setSopSkillCategory(event.target.value)}
            placeholder="分类，例如：文档类 / 运维类 / 应急处置"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <textarea
            value={sopSkillText}
            onChange={(event) => setSopSkillText(event.target.value)}
            placeholder="粘贴 SOP 内容：触发场景、操作步骤、输入资料、输出格式、注意事项..."
            className="min-h-[140px] w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
          />
          <button
            onClick={handleCreateSopSkill}
            disabled={isLoading || isUrlInstalling || isSopCreating}
            className="w-full py-2.5 px-3 rounded-lg border border-accent text-accent hover:bg-accent/10 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isSopCreating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            生成并安装 SOP 技能
          </button>
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="技能分类"
        description="按客户自定义分类筛选技能。创建 SOP 技能或从链接安装技能时填写分类后，会自动出现在这里。"
      >
        <div className="flex flex-wrap gap-2">
          {['全部分类', ...skillCategories].map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => setCategoryFilter(category)}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                categoryFilter === category
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border bg-surface text-text-secondary hover:border-accent/50'
              }`}
            >
              {category}
            </button>
          ))}
        </div>
      </SettingsContentSection>

      {/* Built-in Skills */}
      <SettingsContentSection
        title={t('skills.builtinSkills')}
        description={t('skills.builtinSkillsDesc')}
      >
        {builtinSkills.map((skill) => (
          <SkillCard
            key={skill.id}
            skill={skill}
            onToggleEnabled={() => handleToggleEnabled(skill)}
            onEditPrompt={() => handleEditPrompt(skill)}
            onDelete={null}
            isLoading={isLoading}
          />
        ))}
      </SettingsContentSection>

      {/* Custom Skills */}
      <SettingsContentSection
        title={t('skills.customSkills')}
        description={t('skills.installSkillsDesc')}
      >
        {customSkills.length === 0 ? (
          <div className="text-center py-8 text-text-muted">
            <Package className="w-10 h-10 mx-auto mb-3 opacity-50" />
            <p>{t('skills.noCustomSkills')}</p>
            <p className="text-sm mt-1">{t('skills.installSkillsDesc')}</p>
          </div>
        ) : (
          customSkills.map((skill) => (
            <SkillCard
              key={skill.id}
              skill={skill}
              onToggleEnabled={() => handleToggleEnabled(skill)}
              onEditPrompt={() => handleEditPrompt(skill)}
              onDelete={() => handleDelete(skill.id, skill.name)}
              isLoading={isLoading}
            />
          ))
        )}
      </SettingsContentSection>

      <SettingsContentSection
        title={t('skills.pluginsTitle')}
        description={t('skills.pluginsDesc')}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <button
            onClick={handleBrowsePlugins}
            disabled={isLoading || isPluginLoading}
            className="w-full py-3 px-4 rounded-lg border border-border-subtle hover:border-accent hover:bg-accent/5 transition-all flex items-center justify-center gap-2 text-text-secondary hover:text-accent disabled:opacity-50"
          >
            {isPluginLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Package className="w-5 h-5" />
            )}
            {t('skills.browsePlugins')}
          </button>
          <button
            onClick={handleInstall}
            disabled={isLoading}
            className="w-full py-3 px-4 rounded-lg border-2 border-dashed border-border-subtle hover:border-accent hover:bg-accent/5 transition-all flex items-center justify-center gap-2 text-text-secondary hover:text-accent disabled:opacity-50"
          >
            <Plus className="w-5 h-5" />
            {t('skills.installSkillFromFolder')}
          </button>
        </div>
      </SettingsContentSection>

      {isPluginModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[80vh] overflow-hidden rounded-lg border border-border bg-surface shadow-elevated">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h3 className="text-lg font-semibold text-text-primary">
                {t('skills.pluginListTitle')}
              </h3>
              <button
                onClick={() => setIsPluginModalOpen(false)}
                className="p-2 rounded-lg hover:bg-surface-hover transition-colors"
              >
                <X className="w-5 h-5 text-text-secondary" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto max-h-[65vh]">
              {isPluginLoading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-text-secondary">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : plugins.length === 0 ? (
                <div className="py-8 text-center text-text-muted">{t('skills.noPluginsFound')}</div>
              ) : (
                plugins.map((plugin) => (
                  <div
                    key={plugin.pluginId || plugin.name}
                    className="rounded-lg border border-border bg-surface-hover p-4"
                  >
                    {(() => {
                      const installedPlugin = getCatalogLookupKeys(plugin)
                        .map((key) => installedPluginsByKey[key])
                        .find((item): item is InstalledPlugin => Boolean(item));
                      const installTarget = plugin.pluginId ?? plugin.name;
                      const isInstalling = pluginActionKey === `install:${installTarget}`;
                      const componentEntries = componentOrder.filter(
                        (component) => plugin.componentCounts[component] > 0
                      );
                      const isMarketplaceCatalog = plugin.catalogSource === 'claude-marketplace';
                      const hasKnownComponents = componentEntries.length > 0;
                      const isInstallable = plugin.installable;
                      return (
                        <>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <h4 className="font-medium text-text-primary truncate">
                                  {plugin.name}
                                </h4>
                                {plugin.version && (
                                  <span className="text-xs px-2 py-0.5 rounded bg-surface text-text-muted">
                                    v{plugin.version}
                                  </span>
                                )}
                              </div>
                              {plugin.description && (
                                <p className="text-sm text-text-muted line-clamp-2">
                                  {plugin.description}
                                </p>
                              )}
                              {hasKnownComponents ? (
                                <p className="text-xs text-text-muted mt-2">
                                  {t('skills.pluginComponents', {
                                    skills: plugin.componentCounts.skills,
                                    commands: plugin.componentCounts.commands,
                                    agents: plugin.componentCounts.agents,
                                    hooks: plugin.componentCounts.hooks,
                                    mcp: plugin.componentCounts.mcp,
                                  })}
                                </p>
                              ) : (
                                isMarketplaceCatalog &&
                                !installedPlugin && (
                                  <p className="text-xs text-text-muted mt-2">
                                    {t('skills.pluginComponentsAvailableAfterInstall')}
                                  </p>
                                )
                              )}
                              {hasKnownComponents &&
                                plugin.componentCounts.hooks > 0 &&
                                !installedPlugin && (
                                  <p className="text-xs text-warning mt-1">
                                    {t('skills.pluginComponentHooksDisabledByDefault')}
                                  </p>
                                )}
                              {hasKnownComponents &&
                                plugin.componentCounts.mcp > 0 &&
                                !installedPlugin && (
                                  <p className="text-xs text-warning mt-1">
                                    {t('skills.pluginComponentMcpDisabledByDefault')}
                                  </p>
                                )}
                              {!isInstallable && !isMarketplaceCatalog && (
                                <p className="text-xs text-error mt-1">
                                  {t('skills.pluginNoComponents')}
                                </p>
                              )}
                            </div>
                            {installedPlugin ? (
                              <span className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-success/10 text-success text-sm">
                                <CheckCircle className="w-4 h-4" />
                                {t('skills.pluginInstalled')}
                              </span>
                            ) : (
                              <button
                                onClick={() => handleInstallPlugin(plugin)}
                                disabled={!isInstallable || pluginActionKey !== null}
                                className="px-3 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                              >
                                {isInstalling ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    {t('common.install')}
                                  </span>
                                ) : (
                                  t('skills.pluginInstall')
                                )}
                              </button>
                            )}
                          </div>
                          {installedPlugin && (
                            <div className="mt-3 pt-3 border-t border-border space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-xs text-text-muted">
                                  {installedPlugin.enabled
                                    ? t('skills.pluginAppliedInRuntime')
                                    : t('skills.pluginDisabled')}
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() =>
                                      handleSetPluginEnabled(
                                        installedPlugin,
                                        !installedPlugin.enabled
                                      )
                                    }
                                    disabled={pluginActionKey !== null}
                                    className={`px-3 py-1.5 rounded-md text-xs ${
                                      installedPlugin.enabled
                                        ? 'bg-warning/10 text-warning hover:bg-warning/20'
                                        : 'bg-success/10 text-success hover:bg-success/20'
                                    } disabled:opacity-50`}
                                  >
                                    {installedPlugin.enabled
                                      ? t('skills.pluginDisable')
                                      : t('skills.pluginEnable')}
                                  </button>
                                  <button
                                    onClick={() => handleUninstallPlugin(installedPlugin)}
                                    disabled={pluginActionKey !== null}
                                    className="px-3 py-1.5 rounded-md text-xs bg-error/10 text-error hover:bg-error/20 disabled:opacity-50"
                                  >
                                    {t('skills.pluginManageUninstall')}
                                  </button>
                                </div>
                              </div>
                              <div className="space-y-1">
                                {componentEntries.map((component) => {
                                  const enabled = installedPlugin.componentsEnabled[component];
                                  return (
                                    <div
                                      key={`${installedPlugin.pluginId}:${component}`}
                                      className="flex items-center justify-between gap-2"
                                    >
                                      <div className="text-xs text-text-secondary">
                                        <span className="font-medium">{component}</span>
                                        <span className="text-text-muted">
                                          {' '}
                                          ({plugin.componentCounts[component]})
                                        </span>
                                      </div>
                                      <button
                                        onClick={() =>
                                          handleSetComponentEnabled(
                                            installedPlugin,
                                            component,
                                            !enabled
                                          )
                                        }
                                        disabled={pluginActionKey !== null}
                                        className={`px-2 py-1 rounded text-xs ${
                                          enabled
                                            ? 'bg-success/10 text-success hover:bg-success/20'
                                            : 'bg-surface text-text-muted hover:bg-surface-active'
                                        } disabled:opacity-50`}
                                      >
                                        {enabled
                                          ? t('skills.pluginDisable')
                                          : t('skills.pluginEnable')}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {pluginToastMessage && (
        <div className="fixed right-6 bottom-6 z-[80] max-w-md rounded-lg border border-success/30 bg-surface px-4 py-3 shadow-elevated">
          <div className="flex items-start gap-2 text-success text-sm">
            <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{pluginToastMessage}</span>
          </div>
        </div>
      )}

      {editingPrompt && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 px-4">
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-elevated">
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div>
                <h3 className="text-lg font-semibold text-text-primary">技能详情与提示词</h3>
                <p className="mt-1 text-sm text-text-secondary">
                  {editingPrompt.displayName || editingPrompt.name}
                </p>
                <p className="mt-1 text-xs text-text-muted break-all">{editingPrompt.path}</p>
              </div>
              <button
                onClick={closeSkillDetail}
                className="rounded-lg p-2 text-text-muted hover:bg-surface-hover hover:text-text-primary"
                title="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto px-5 py-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-3">
                <div className="grid gap-2 rounded-xl border border-border bg-background p-3 text-sm sm:grid-cols-2">
                  <div>
                    <span className="text-text-muted">运行状态：</span>
                    <span
                      className={
                        editingPrompt.runtimeStatus === 'invalid' ? 'text-error' : 'text-success'
                      }
                    >
                      {editingPrompt.runtimeStatus === 'invalid' ? '不可调用' : '可调用'}
                    </span>
                  </div>
                  <div className="break-all">
                    <span className="text-text-muted">调用标识：</span>
                    <span className="font-mono text-text-primary">{editingPrompt.name}</span>
                  </div>
                </div>

                {(editingPrompt.validation?.errors.length ||
                  editingPrompt.validation?.warnings.length) && (
                  <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs">
                    {editingPrompt.validation?.errors.map((message) => (
                      <div key={`error:${message}`} className="flex gap-2 text-error">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{message}</span>
                      </div>
                    ))}
                    {editingPrompt.validation?.warnings.map((message) => (
                      <div key={`warning:${message}`} className="flex gap-2 text-warning">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-sm text-text-secondary">
                  这里编辑的是技能的 `SKILL.md`。保存后，模型下一次调用该技能时会读取新的提示词。
                </p>
                <textarea
                  value={editingContent}
                  onChange={(event) => setEditingContent(event.target.value)}
                  spellCheck={false}
                  className="h-[42vh] min-h-72 w-full resize-none rounded-xl border border-border bg-background px-3 py-3 font-mono text-xs leading-5 text-text-primary outline-none focus:border-accent"
                />
              </div>

              <aside className="min-w-0 space-y-3">
                <div className="rounded-xl border border-border bg-background p-3">
                  <h4 className="text-sm font-medium text-text-primary">资源文件</h4>
                  <p className="mt-1 text-xs text-text-muted">
                    技能附带的脚本、结构约束、参考资料和示例都在这里。
                  </p>
                  <div className="mt-3 max-h-52 space-y-1 overflow-y-auto">
                    {editingPrompt.resources?.length ? (
                      editingPrompt.resources.map((resource) => (
                        <button
                          key={resource.relativePath}
                          type="button"
                          onClick={() => void handleSelectResource(resource)}
                          className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            selectedResource?.relativePath === resource.relativePath
                              ? 'border-accent bg-accent/10'
                              : 'border-transparent hover:border-border hover:bg-surface-hover'
                          }`}
                        >
                          <span className="block break-all font-mono text-xs text-text-primary">
                            {resource.relativePath}
                          </span>
                          <span className="mt-1 block text-[11px] text-text-muted">
                            {resource.kind} · {formatResourceSize(resource.size)}
                          </span>
                          {resource.description && (
                            <span className="mt-1 block text-[11px] text-text-secondary">
                              {resource.description}
                            </span>
                          )}
                        </button>
                      ))
                    ) : (
                      <p className="py-3 text-xs text-text-muted">该技能没有附加资源文件。</p>
                    )}
                  </div>
                </div>

                {selectedResource && (
                  <div className="rounded-xl border border-border bg-background p-3">
                    <h4 className="break-all font-mono text-xs font-medium text-text-primary">
                      {selectedResource.relativePath}
                    </h4>
                    <p className="mt-1 text-[11px] text-text-muted">
                      {selectedResource.kind} · {formatResourceSize(selectedResource.size)}
                    </p>
                    {selectedResource.content !== undefined ? (
                      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-muted p-3 font-mono text-[11px] leading-5 text-text-secondary">
                        {selectedResource.content}
                      </pre>
                    ) : (
                      <p className="mt-3 rounded-lg bg-surface-muted p-3 text-xs text-text-muted">
                        这是二进制资源，可确认文件存在和大小，但不在文本窗口中编辑。
                      </p>
                    )}
                  </div>
                )}
              </aside>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
              <button
                onClick={closeSkillDetail}
                className="rounded-lg border border-border px-4 py-2 text-sm text-text-secondary hover:bg-surface-hover"
              >
                取消
              </button>
              <button
                onClick={handleSavePrompt}
                disabled={isPromptSaving}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                {isPromptSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                保存提示词
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SkillCard({
  skill,
  onToggleEnabled,
  onEditPrompt,
  onDelete,
  isLoading,
}: {
  skill: Skill;
  onToggleEnabled: () => void;
  onEditPrompt: () => void;
  onDelete: (() => void) | null;
  isLoading: boolean;
}) {
  const { t } = useTranslation();
  const isBuiltin = skill.type === 'builtin';
  const display = getSkillDisplay(skill);

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <div
              className={`w-3 h-3 rounded-full ${skill.enabled ? 'bg-success' : 'bg-text-muted'}`}
            />
            <h3 className="font-medium text-text-primary">{display.name}</h3>
            <span
              className={`px-2 py-0.5 text-xs rounded ${
                isBuiltin
                  ? 'bg-accent/10 text-accent'
                  : skill.type === 'mcp'
                    ? 'bg-mcp/10 text-mcp'
                    : 'bg-success/10 text-success'
              }`}
            >
              {skill.type.toUpperCase()}
            </span>
            <span className="rounded bg-surface-muted px-2 py-0.5 text-xs text-text-secondary">
              {display.category}
            </span>
            {skill.runtimeStatus === 'invalid' && (
              <span className="rounded bg-error/10 px-2 py-0.5 text-xs text-error">不可调用</span>
            )}
          </div>
          <p className="text-sm text-text-muted ml-6 line-clamp-2">{display.description}</p>
          <p className="text-[11px] text-text-muted/80 ml-6 mt-1">调用标识：{skill.name}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onEditPrompt}
            disabled={isLoading}
            className="p-2 rounded-lg bg-surface-muted text-text-secondary hover:bg-surface-active transition-colors disabled:opacity-50"
            title="编辑提示词"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleEnabled}
            disabled={isLoading || skill.runtimeStatus === 'invalid'}
            className={`p-2 rounded-lg transition-colors ${
              skill.enabled
                ? 'bg-success/10 text-success hover:bg-success/20'
                : 'bg-surface-muted text-text-muted hover:bg-surface-active'
            }`}
            title={skill.enabled ? t('common.disable') : t('common.enable')}
          >
            {skill.enabled ? <Power className="w-4 h-4" /> : <PowerOff className="w-4 h-4" />}
          </button>
          {onDelete && (
            <button
              onClick={onDelete}
              disabled={isLoading}
              className="p-2 rounded-lg bg-error/10 text-error hover:bg-error/20 transition-colors"
              title={t('common.delete')}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function getSkillDisplay(skill: Skill): { name: string; description: string; category: string } {
  const normalized = skill.name.toLowerCase();
  const dictionary: Record<string, { name: string; description: string }> = {
    docx: {
      name: 'Word 文档处理',
      description: '创建、读取、修改和格式化 Word 文档，适合正式报告和模板化文档产出。',
    },
    pdf: {
      name: 'PDF 文档处理',
      description: '读取、生成、拆分、合并和检查 PDF 文件，适合报告归档与版式确认。',
    },
    pptx: {
      name: 'PPT 演示文稿处理',
      description: '创建和修改 PowerPoint 演示文稿，适合汇报材料和展示型成果。',
    },
    xlsx: {
      name: 'Excel 表格处理',
      description: '读取、清洗、分析和生成表格数据，支持指标、公式和图表类工作。',
    },
    'skill-creator': {
      name: '技能创建助手',
      description: '把 SOP、专家经验和固定工作方法封装成可被智能体调用的技能。',
    },
    'executive-ops-weekly-report': {
      name: '管理层运维周报',
      description: '从混乱运维数据中提炼风险、趋势、影响和行动项，生成管理层周报。',
    },
    'failure-postmortem-expert': {
      name: '故障复盘专家',
      description: '梳理故障时间线、根因、处置过程、影响范围和改进措施。',
    },
    'incident-response-expert': {
      name: '应急响应专家',
      description: '面向突发告警进行诊断、关联分析、分级处置和应急建议生成。',
    },
    'command-duty-intelligence-analyst': {
      name: '指挥所日常值班情报分析',
      description: '汇总多单位上报态势、值班记录和风险信号，形成值班分析材料。',
    },
    'multi-source-ops-data-analyst': {
      name: '多源运维数据分析',
      description: '对日志、指标、告警、工单和巡检数据进行聚合、趋势判断和异常解释。',
    },
    'readiness-briefing-writer': {
      name: '值班态势简报生成',
      description: '把当日态势、重点风险、处置进展和待办事项整理成领导可读简报。',
    },
    'risk-early-warning-analyst': {
      name: '风险预警研判',
      description: '识别苗头性风险，给出等级、证据链、趋势和建议动作。',
    },
    'data-completeness-inspector': {
      name: '数据完备性巡检',
      description: '检查日报、监控、工单、资产和知识库数据是否缺项、迟报或口径不一致。',
    },
    cad: {
      name: '机械 CAD 三维建模',
      description:
        '生成、修改、检查和导出 STEP/STL/GLB 等机械 CAD 模型，适合结构件、装配件和参数化机械制图。',
    },
    'cad-viewer': {
      name: 'CAD 模型查看器',
      description:
        '打开和预览 STEP、STL、DXF、URDF、SDF 等模型文件，用于检查三维模型、二维图纸和装配结构。',
    },
    dxf: {
      name: '二维 DXF 制图',
      description: '生成和校验二维 DXF 图纸，适合板材轮廓、孔位、加工草图和工程平面图。',
    },
    'implicit-cad': {
      name: '隐式 3D 造型',
      description:
        '使用隐式建模方式生成可视化三维形体，适合快速构思复杂曲面、概念模型和轻量 3D 展示。',
    },
    gcode: {
      name: '3D 打印 G-code',
      description: '检查、切片和验证 FDM 3D 打印 G-code，适合从三维模型到打印路径的交付检查。',
    },
    'step-parts': {
      name: '标准件 STEP 检索',
      description: '查找和下载常见标准件的 STEP 模型，适合电机、执行器、连接件和机械零部件选型。',
    },
    urdf: {
      name: '机器人 URDF 建模',
      description: '生成和校验机器人 URDF 描述文件，适合机械臂、移动平台和机器人结构建模。',
    },
    sdf: {
      name: '仿真 SDF 建模',
      description: '生成和校验 SDF 仿真模型与场景，适合机器人、设备和环境仿真。',
    },
    srdf: {
      name: '机器人 SRDF 规划配置',
      description: '生成 MoveIt2 SRDF 语义配置，适合机械臂规划组、末端执行器和碰撞矩阵配置。',
    },
    'academic-paper': {
      name: '科研论文写作流水线',
      description: '组织论文选题、提纲、摘要、正文、引用和修改流程，适合学术论文和研究报告写作。',
    },
    'academic-paper-reviewer': {
      name: '科研论文评审专家',
      description: '从编辑、审稿人和反方视角审阅论文，指出结构、论证、方法、引用和表达问题。',
    },
    'academic-pipeline': {
      name: '科研项目全流程助手',
      description: '串联研究、写作、完整性检查、评审、修改和再审流程，适合高质量论文交付。',
    },
    'deep-research': {
      name: '深度研究智能体',
      description: '围绕复杂主题进行多阶段研究、资料梳理、观点比对和结构化分析。',
    },
    'find skills': {
      name: '技能查找助手',
      description: '根据任务意图查找和推荐合适的技能，帮助智能体选择正确工作方法。',
    },
    'find-skills': {
      name: '技能查找助手',
      description: '根据任务意图查找和推荐合适的技能，帮助智能体选择正确工作方法。',
    },
    fundskill: {
      name: '基金分析技能',
      description: '面向基金、市场和投资材料的分析整理技能。',
    },
    'humanizer zh': {
      name: '中文文本润色',
      description: '把生硬文本改写为更自然、顺畅、符合中文表达习惯的版本。',
    },
    'humanizer-zh': {
      name: '中文文本润色',
      description: '把生硬文本改写为更自然、顺畅、符合中文表达习惯的版本。',
    },
    last30days: {
      name: '近 30 天舆情研究',
      description: '研究最近 30 天内社交媒体、社区和网页上的真实讨论与趋势。',
    },
    'product manager toolkit': {
      name: '产品经理工具箱',
      description: '用于需求分析、产品方案、用户故事、路线图和竞品研究。',
    },
    'product-manager-toolkit': {
      name: '产品经理工具箱',
      description: '用于需求分析、产品方案、用户故事、路线图和竞品研究。',
    },
    'youtube clipper': {
      name: '视频智能剪辑',
      description: '用于视频片段分析、字幕处理、摘要生成和短视频剪辑流程。',
    },
    'youtube-clipper': {
      name: '视频智能剪辑',
      description: '用于视频片段分析、字幕处理、摘要生成和短视频剪辑流程。',
    },
  };

  if (dictionary[normalized]) {
    return {
      ...dictionary[normalized],
      name: skill.displayName?.trim() || dictionary[normalized].name,
      category: skill.category?.trim() || '未分类',
    };
  }

  return {
    name: skill.displayName?.trim() || toChineseSkillName(skill.name),
    description: skill.description
      ? translateSkillDescription(skill.description)
      : '自定义技能，可在这里编辑提示词并用于生成报告、分析数据或执行固定工作流程。',
    category: skill.category?.trim() || '未分类',
  };
}

function formatResourceSize(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function toChineseSkillName(name: string): string {
  const converted = name
    .replace(/[-_]+/g, ' ')
    .replace(/\bops\b/gi, '运维')
    .replace(/\breport\b/gi, '报告')
    .replace(/\bincident\b/gi, '事件')
    .replace(/\bskill\b/gi, '技能')
    .replace(/\bexpert\b/gi, '专家')
    .trim();
  return /[\u4e00-\u9fff]/.test(converted) ? converted : `自定义技能：${converted || name}`;
}

function translateSkillDescription(description: string): string {
  if (/[\u4e00-\u9fff]/.test(description)) {
    return description;
  }
  return `自定义技能：${description}`;
}

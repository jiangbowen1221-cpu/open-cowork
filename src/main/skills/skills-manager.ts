/**
 * @module main/skills/skills-manager
 *
 * Skill discovery and lifecycle (999 lines).
 *
 * Responsibilities:
 * - Discovers built-in skills from .claude/skills/ directories
 * - Parses SKILL.md front-matter for metadata (name, description, triggers)
 * - Hot-reload via chokidar file watcher
 * - Plugin install/uninstall from npm-style package specs
 *
 * Dependencies: config-store, database, chokidar
 */
import * as fs from 'fs';
import * as crypto from 'node:crypto';
import * as os from 'os';
import * as path from 'path';
import { execFile } from 'child_process';
import { app } from 'electron';
import { promisify } from 'util';
import chokidar, { type FSWatcher } from 'chokidar';
import type {
  Skill,
  PluginInstallResult,
  SkillCreateFromTextInput,
  SkillInstallFromUrlInput,
  SkillInstallOperationResult,
  SkillResourceDocument,
} from '../../renderer/types';
import type { DatabaseInstance } from '../db/database';
import { log, logError, logWarn } from '../utils/logger';
import { isPathWithinRoot } from '../tools/path-containment';
import { inspectSkillDirectory, type SkillInspection } from './skill-inspector';

const execFileAsync = promisify(execFile);

/**
 * Validate that a skill name is safe for use as a directory name.
 * Rejects names containing path separators or parent directory references.
 */
function validateSkillName(name: string): void {
  if (!name || /[/\\]|\.\./.test(name)) {
    throw new Error(`Invalid skill name: ${name}`);
  }
}

/**
 * Check if a path is a dangling symlink (symlink whose target no longer exists).
 */
function isDanglingSymlink(filePath: string): boolean {
  try {
    const lstat = fs.lstatSync(filePath);
    if (!lstat.isSymbolicLink()) return false;
    // Symlink exists — check if the target is reachable
    try {
      fs.statSync(filePath);
      return false; // target exists, not dangling
    } catch {
      return true; // target unreachable
    }
  } catch {
    return false; // path itself doesn't exist
  }
}

interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

interface SkillConfig {
  name: string;
  description?: string;
  category?: string;
  type: 'mcp' | 'custom';
  mcp?: McpServerConfig;
  enabled?: boolean;
}

interface PluginManifest {
  name?: string;
  description?: string;
  version?: string;
}

interface SkillsManagerOptions {
  getConfiguredGlobalSkillsPath?: () => string | undefined;
  setConfiguredGlobalSkillsPath?: (nextPath: string) => void;
  watchStorage?: boolean;
}

interface GitHubSkillSource {
  cloneUrl: string;
  subPath?: string;
}

export interface SkillsStorageChangeEvent {
  path: string;
  reason: 'updated' | 'path_changed' | 'fallback' | 'watcher_error';
  message?: string;
}

export interface SetGlobalSkillsPathResult {
  path: string;
  migratedCount: number;
  skippedCount: number;
}

/**
 * SkillsManager - Manages skill loading and MCP server lifecycle
 *
 * Skills loading priority:
 * 1. Project-level: <project>/.skills/ or <project>/skills/
 * 2. Global: <userData>/claude/skills/ (includes ~/.claude/skills read-only)
 * 3. Built-in skills
 */
export class SkillsManager {
  private db: DatabaseInstance;
  private loadedSkills: Map<string, Skill> = new Map();
  private skillPaths: Map<string, string> = new Map();
  private runningServers: Map<string, { process: unknown; skill: Skill }> = new Map();
  private getConfiguredGlobalSkillsPathFn?: () => string | undefined;
  private setConfiguredGlobalSkillsPathFn?: (nextPath: string) => void;
  private watchStorageEnabled: boolean;
  private storageWatcher: FSWatcher | null = null;
  private storagePollingTimer: NodeJS.Timeout | null = null;
  private lastStorageSignature = '';
  private loadedGlobalSkillsSignature = '';
  private globalSkillsLoaded = false;
  private storageCallbacks = new Set<(event: SkillsStorageChangeEvent) => void>();

  private createSkillRecord(id: string, type: Skill['type'], inspection: SkillInspection): Skill {
    return {
      id,
      name: inspection.runtimeName,
      displayName: inspection.displayName,
      applicationDisplayName: inspection.applicationDisplayName,
      description: inspection.description,
      category: inspection.category,
      aliases: inspection.aliases,
      source: inspection.source,
      rootPath: inspection.rootPath,
      runtimeStatus: inspection.runtimeStatus,
      validation: inspection.validation,
      resources: inspection.resources,
      applicationGuide: inspection.applicationGuide,
      type,
      enabled: true,
      createdAt: Date.now(),
    };
  }

  constructor(db: DatabaseInstance, options: SkillsManagerOptions = {}) {
    this.db = db;
    this.getConfiguredGlobalSkillsPathFn = options.getConfiguredGlobalSkillsPath;
    this.setConfiguredGlobalSkillsPathFn = options.setConfiguredGlobalSkillsPath;
    this.watchStorageEnabled = options.watchStorage === true;
    this.loadBuiltinSkills();
    if (this.watchStorageEnabled) {
      this.startStorageWatcher();
    }
  }

  /**
   * Load built-in skills
   */
  private loadBuiltinSkills(): void {
    // Load skills from .claude/skills directory (like pdf, xlsx, docx, pptx)
    const builtinSkillsPath = this.getBuiltinSkillsPath();
    if (builtinSkillsPath) {
      try {
        const skillDirs = fs.readdirSync(builtinSkillsPath);

        for (const dir of skillDirs) {
          const skillPath = path.join(builtinSkillsPath, dir);

          if (isDanglingSymlink(skillPath)) {
            logWarn(`[Skills] Skipping dangling symlink in built-in skills: ${skillPath}`);
            continue;
          }

          let stat: fs.Stats;
          try {
            stat = fs.statSync(skillPath);
          } catch {
            continue;
          }

          if (!stat.isDirectory()) continue;

          // Look for SKILL.md
          const skillMdPath = path.join(skillPath, 'SKILL.md');
          if (!fs.existsSync(skillMdPath)) continue;

          const inspection = inspectSkillDirectory(skillPath, 'builtin');
          const skill = this.createSkillRecord(`builtin-${dir}`, 'builtin', inspection);

          this.loadedSkills.set(skill.id, skill);
          this.skillPaths.set(skill.id, skillPath);
          log(`Loaded built-in skill: ${skill.name}`);
        }
      } catch (error) {
        logError('Failed to load built-in skills from .claude/skills:', error);
      }
    }
  }

  /**
   * Get the built-in skills directory path
   */
  private getBuiltinSkillsPath(): string {
    const appPath = app.getAppPath();
    const unpackedPath = appPath.replace(/\.asar$/, '.asar.unpacked');

    const possiblePaths = [
      // Development
      path.join(__dirname, '..', '..', '..', '.claude', 'skills'),
      // Production: extraResources extracts .claude/skills → resources/skills
      path.join(process.resourcesPath || '', 'skills'),
      // Legacy: in app.asar.unpacked (for older builds with asarUnpack)
      ...(this.physicalDirExists(path.join(unpackedPath, '.claude', 'skills'))
        ? [path.join(unpackedPath, '.claude', 'skills')]
        : []),
      // Last resort: read from inside the asar archive (Electron intercepts this)
      path.join(appPath, '.claude', 'skills'),
    ];

    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        return p;
      }
    }

    return '';
  }

  /**
   * Check if a directory physically exists on disk, bypassing Electron's
   * asar interception. Uses try/catch with lstatSync on the real filesystem.
   */
  private physicalDirExists(dirPath: string): boolean {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const originalFs = require('original-fs') as typeof import('fs');
      return originalFs.existsSync(dirPath) && originalFs.statSync(dirPath).isDirectory();
    } catch {
      return false;
    }
  }

  private getDefaultGlobalSkillsPath(): string {
    return path.join(app.getPath('userData'), 'claude', 'skills');
  }

  getGlobalSkillsPath(): string {
    const fallbackPath = this.getDefaultGlobalSkillsPath();
    const configuredPath = (this.getConfiguredGlobalSkillsPathFn?.() || '').trim();
    const preferredPath = configuredPath ? path.resolve(configuredPath) : fallbackPath;

    // Validate resolved path is within expected directories
    if (configuredPath) {
      const resolved = path.resolve(configuredPath);
      const allowedBases = [app.getPath('userData'), app.getPath('home'), process.cwd()];
      const isWithinAllowed = allowedBases.some((base) => isPathWithinRoot(resolved, base));
      if (!isWithinAllowed) {
        throw new Error(`Skills path outside allowed directories: ${resolved}`);
      }
    }

    try {
      if (!fs.existsSync(preferredPath)) {
        fs.mkdirSync(preferredPath, { recursive: true });
      }
      if (!fs.statSync(preferredPath).isDirectory()) {
        throw new Error('Configured path is not a directory');
      }
      return preferredPath;
    } catch (error) {
      if (preferredPath !== fallbackPath) {
        logWarn(
          `[Skills] Configured skills path is unavailable, fallback to default: ${preferredPath}`
        );
        this.setConfiguredGlobalSkillsPathFn?.('');
        this.emitStorageEvent({
          path: fallbackPath,
          reason: 'fallback',
          message: 'Configured skills directory is unavailable, fallback to default directory.',
        });
      }
      if (!fs.existsSync(fallbackPath)) {
        fs.mkdirSync(fallbackPath, { recursive: true });
      }
      return fallbackPath;
    }
  }

  onStorageChanged(callback: (event: SkillsStorageChangeEvent) => void): () => void {
    this.storageCallbacks.add(callback);
    return () => {
      this.storageCallbacks.delete(callback);
    };
  }

  private emitStorageEvent(event: SkillsStorageChangeEvent): void {
    this.invalidateGlobalSkillsCache();
    for (const callback of this.storageCallbacks) {
      try {
        callback(event);
      } catch (error) {
        logError('[Skills] Storage change callback failed:', error);
      }
    }
  }

  private clearSkillsBySource(source: 'project' | 'global'): void {
    const prefix = `${source}-`;
    for (const key of Array.from(this.loadedSkills.keys())) {
      if (key.startsWith(prefix)) {
        this.loadedSkills.delete(key);
        this.skillPaths.delete(key);
      }
    }
  }

  private invalidateGlobalSkillsCache(): void {
    this.loadedGlobalSkillsSignature = '';
    this.globalSkillsLoaded = false;
  }

  private computeStorageSignature(storagePath: string): string {
    try {
      if (!fs.existsSync(storagePath) || !fs.statSync(storagePath).isDirectory()) {
        return '';
      }
      const entries = fs.readdirSync(storagePath, { withFileTypes: true });
      const parts = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => {
          const skillMdPath = path.join(storagePath, entry.name, 'SKILL.md');
          if (!fs.existsSync(skillMdPath)) {
            return null;
          }
          const stat = fs.statSync(skillMdPath);
          return `${entry.name}:${stat.mtimeMs}`;
        })
        .filter((value): value is string => Boolean(value))
        .sort();
      return parts.join('|');
    } catch {
      return '';
    }
  }

  private stopStorageWatcher(): void {
    if (this.storageWatcher) {
      this.storageWatcher.close().catch((error) => {
        logError('[Skills] Failed to close storage watcher:', error);
      });
      this.storageWatcher = null;
    }
    if (this.storagePollingTimer) {
      clearInterval(this.storagePollingTimer);
      this.storagePollingTimer = null;
    }
  }

  private startStoragePolling(storagePath: string): void {
    if (this.storagePollingTimer) {
      return;
    }
    this.storagePollingTimer = setInterval(() => {
      const nextSignature = this.computeStorageSignature(storagePath);
      if (nextSignature !== this.lastStorageSignature) {
        this.lastStorageSignature = nextSignature;
        this.emitStorageEvent({ path: storagePath, reason: 'updated' });
      }
    }, 3000);
  }

  private startStorageWatcher(): void {
    this.stopStorageWatcher();
    const storagePath = this.getGlobalSkillsPath();
    this.lastStorageSignature = this.computeStorageSignature(storagePath);

    try {
      this.storageWatcher = chokidar.watch(storagePath, {
        ignoreInitial: true,
        depth: 3,
        awaitWriteFinish: {
          stabilityThreshold: 200,
          pollInterval: 100,
        },
      });
      this.storageWatcher.on('all', () => {
        const nextSignature = this.computeStorageSignature(storagePath);
        if (nextSignature !== this.lastStorageSignature) {
          this.lastStorageSignature = nextSignature;
          this.emitStorageEvent({ path: storagePath, reason: 'updated' });
        }
      });
      this.storageWatcher.on('error', (error) => {
        logError('[Skills] Storage watcher failed:', error);
        this.emitStorageEvent({
          path: storagePath,
          reason: 'watcher_error',
          message: error instanceof Error ? error.message : String(error),
        });
        this.startStoragePolling(storagePath);
      });
    } catch (error) {
      logError('[Skills] Failed to start storage watcher:', error);
      this.emitStorageEvent({
        path: storagePath,
        reason: 'watcher_error',
        message: error instanceof Error ? error.message : String(error),
      });
      this.startStoragePolling(storagePath);
    }
  }

  /**
   * Remove dangling symlinks from a directory (e.g. leftover links to a
   * previous app bundle after an upgrade).
   */
  private cleanDanglingSymlinks(dir: string): void {
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return; // directory unreadable — nothing to clean
    }
    for (const entry of entries) {
      const entryPath = path.join(dir, entry);
      if (isDanglingSymlink(entryPath)) {
        try {
          fs.unlinkSync(entryPath);
          log(`[Skills] Cleaned up dangling symlink: ${entryPath}`);
        } catch (err) {
          logWarn(`[Skills] Could not remove dangling symlink ${entryPath}: ${err}`);
        }
      }
    }
  }

  private getUserSkillsPaths(): string[] {
    const home = app.getPath('home');
    return [
      path.join(home, '.claude', 'skills'),
      path.join(home, '.agents', 'skills'),
      path.join(home, '.codex', 'skills'),
    ];
  }

  private async importUserSkillsFromPath(
    sourceSkillsPath: string,
    globalSkillsPath: string
  ): Promise<void> {
    if (!fs.existsSync(sourceSkillsPath)) {
      return;
    }
    if (path.resolve(sourceSkillsPath) === path.resolve(globalSkillsPath)) {
      return;
    }

    const entries = fs.readdirSync(sourceSkillsPath, { withFileTypes: true });
    for (const entry of entries) {
      // Dirent.isDirectory() returns false for symlinks; check symlinks separately
      const sourcePath = path.join(sourceSkillsPath, entry.name);
      if (entry.isSymbolicLink()) {
        if (isDanglingSymlink(sourcePath)) {
          logWarn(`[Skills] Skipping dangling symlink in user skills: ${sourcePath}`);
          continue;
        }
        // Valid symlink — resolve to check if it's a directory
        try {
          if (!fs.statSync(sourcePath).isDirectory()) continue;
        } catch {
          continue;
        }
      } else if (!entry.isDirectory()) {
        continue;
      }

      if (!fs.existsSync(path.join(sourcePath, 'SKILL.md'))) {
        continue;
      }

      const targetPath = path.join(globalSkillsPath, entry.name);

      // Clean up dangling symlinks at the target before re-importing
      if (isDanglingSymlink(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
          logWarn(`[Skills] Removed dangling symlink at target: ${targetPath}`);
        } catch (unlinkErr) {
          logError(`[Skills] Failed to remove dangling symlink: ${targetPath}`, unlinkErr);
          continue;
        }
      } else if (fs.existsSync(targetPath)) {
        continue;
      }

      try {
        fs.symlinkSync(sourcePath, targetPath, 'dir');
      } catch (err) {
        try {
          await this.copyDirectory(sourcePath, targetPath);
        } catch (copyErr) {
          logError(`Failed to import user skill from ${sourcePath}:`, copyErr);
        }
      }
    }
  }

  private async importUserSkills(globalSkillsPath: string): Promise<void> {
    const seen = new Set<string>();
    for (const sourceSkillsPath of this.getUserSkillsPaths()) {
      const resolved = path.resolve(sourceSkillsPath);
      if (seen.has(resolved)) {
        continue;
      }
      seen.add(resolved);
      await this.importUserSkillsFromPath(sourceSkillsPath, globalSkillsPath);
    }
  }

  /**
   * Load skills from a project directory
   */
  async loadProjectSkills(projectPath: string): Promise<Skill[]> {
    const skills: Skill[] = [];
    this.clearSkillsBySource('project');

    // Check for .skills/ or skills/ directory
    const skillsDirs = [path.join(projectPath, '.skills'), path.join(projectPath, 'skills')];

    for (const skillsDir of skillsDirs) {
      if (fs.existsSync(skillsDir) && fs.statSync(skillsDir).isDirectory()) {
        const loadedSkills = await this.loadSkillsFromDirectory(skillsDir, 'project');
        skills.push(...loadedSkills);
      }
    }

    return skills;
  }

  /**
   * Load global skills from user config directory
   */
  async loadGlobalSkills(): Promise<Skill[]> {
    const globalSkillsPath = this.getGlobalSkillsPath();

    if (!fs.existsSync(globalSkillsPath)) {
      fs.mkdirSync(globalSkillsPath, { recursive: true });
    }

    // Proactively clean up dangling symlinks left by previous app versions
    this.cleanDanglingSymlinks(globalSkillsPath);

    await this.importUserSkills(globalSkillsPath);
    const signature = this.computeStorageSignature(globalSkillsPath);
    if (this.globalSkillsLoaded && signature === this.loadedGlobalSkillsSignature) {
      return Array.from(this.loadedSkills.values()).filter((skill) =>
        skill.id.startsWith('global-')
      );
    }

    this.clearSkillsBySource('global');
    const skills = await this.loadSkillsFromDirectory(globalSkillsPath, 'global');
    this.loadedGlobalSkillsSignature = signature;
    this.globalSkillsLoaded = true;
    return skills;
  }

  async setGlobalSkillsPath(newPath: string, migrate = true): Promise<SetGlobalSkillsPathResult> {
    const trimmed = newPath.trim();
    if (!trimmed) {
      throw new Error('Skills directory path cannot be empty');
    }

    const sourcePath = this.getGlobalSkillsPath();
    const targetPath = path.resolve(trimmed);

    if (fs.existsSync(targetPath) && !fs.statSync(targetPath).isDirectory()) {
      throw new Error('Target path is not a directory');
    }
    if (!fs.existsSync(targetPath)) {
      fs.mkdirSync(targetPath, { recursive: true });
    }

    let migratedCount = 0;
    let skippedCount = 0;
    if (migrate && sourcePath !== targetPath && fs.existsSync(sourcePath)) {
      const entries = fs.readdirSync(sourcePath, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }
        // Validate entry name does not contain path traversal characters
        if (/[/\\]|\.\./.test(entry.name)) {
          logWarn(`[Skills] Skipping migration of entry with unsafe name: ${entry.name}`);
          continue;
        }
        const sourceEntryPath = path.join(sourcePath, entry.name);
        const targetEntryPath = path.join(targetPath, entry.name);
        if (fs.existsSync(targetEntryPath)) {
          skippedCount += 1;
          continue;
        }
        await this.copyDirectory(sourceEntryPath, targetEntryPath);
        migratedCount += 1;
      }
    }

    this.setConfiguredGlobalSkillsPathFn?.(targetPath);
    if (this.watchStorageEnabled) {
      this.startStorageWatcher();
    }
    this.invalidateGlobalSkillsCache();
    await this.loadGlobalSkills();
    this.emitStorageEvent({ path: targetPath, reason: 'path_changed' });

    return { path: targetPath, migratedCount, skippedCount };
  }

  /**
   * Load skills from a directory
   */
  private async loadSkillsFromDirectory(
    dir: string,
    source: 'project' | 'global'
  ): Promise<Skill[]> {
    const skills: Skill[] = [];

    try {
      const entries = fs.readdirSync(dir);

      for (const entry of entries) {
        const entryPath = path.join(dir, entry);

        // Skip dangling symlinks (e.g. leftover links to a previous app bundle)
        if (isDanglingSymlink(entryPath)) {
          logWarn(`[Skills] Skipping dangling symlink: ${entryPath}`);
          continue;
        }

        let stat: fs.Stats;
        try {
          stat = fs.statSync(entryPath);
        } catch {
          continue; // skip entries that can't be stat'd
        }

        // Check if it's a directory with SKILL.md
        if (stat.isDirectory()) {
          const skillMdPath = path.join(entryPath, 'SKILL.md');
          if (fs.existsSync(skillMdPath)) {
            const inspection = inspectSkillDirectory(entryPath, source);
            const skill = this.createSkillRecord(`${source}-${entry}`, 'custom', inspection);

            skills.push(skill);
            this.loadedSkills.set(skill.id, skill);
            this.skillPaths.set(skill.id, entryPath);
          }
        }
        // Also support legacy .json config files
        else if (entry.endsWith('.json')) {
          try {
            const content = fs.readFileSync(entryPath, 'utf-8');
            const config: SkillConfig = JSON.parse(content);

            const skill: Skill = {
              id: `${source}-${path.basename(entry, '.json')}`,
              name: config.name,
              description: config.description,
              category: config.category,
              type: config.type === 'mcp' ? 'mcp' : 'custom',
              enabled: config.enabled !== false,
              config: config.mcp ? { mcp: config.mcp } : undefined,
              createdAt: Date.now(),
            };

            skills.push(skill);
            this.loadedSkills.set(skill.id, skill);
            this.skillPaths.set(skill.id, entryPath);
          } catch (error) {
            logError(`Failed to load skill from ${entryPath}:`, error);
          }
        }
      }
    } catch (error) {
      logError(`Failed to read skills directory ${dir}:`, error);
    }

    return skills;
  }

  /**
   * Get all active skills for a session
   */
  async getActiveSkills(_sessionId: string, projectPath?: string): Promise<Skill[]> {
    const skills: Skill[] = [];

    // 1. Add built-in skills
    for (const skill of this.loadedSkills.values()) {
      if (skill.type === 'builtin' && skill.enabled) {
        skills.push(skill);
      }
    }

    // 2. Add global skills
    const globalSkills = await this.loadGlobalSkills();
    skills.push(...globalSkills.filter((s) => s.enabled));

    // 3. Add project skills (highest priority, can override)
    if (projectPath) {
      const projectSkills = await this.loadProjectSkills(projectPath);

      // Project skills can override global/builtin by name
      for (const projectSkill of projectSkills) {
        if (!projectSkill.enabled) continue;

        const existingIndex = skills.findIndex((s) => s.name === projectSkill.name);
        if (existingIndex >= 0) {
          skills[existingIndex] = projectSkill;
        } else {
          skills.push(projectSkill);
        }
      }
    }

    return skills;
  }

  getSkillPaths(): string[] {
    return Array.from(
      new Set(
        Array.from(this.loadedSkills.values())
          .filter(
            (skill): skill is Skill & { rootPath: string } =>
              skill.enabled && skill.runtimeStatus === 'ready' && Boolean(skill.rootPath)
          )
          .map((skill) => skill.rootPath)
      )
    );
  }

  /**
   * Start an MCP server for a skill
   */
  async startMcpServer(skill: Skill): Promise<void> {
    if (skill.type !== 'mcp' || !skill.config?.mcp) {
      throw new Error('Skill is not an MCP skill');
    }

    if (this.runningServers.has(skill.id)) {
      log(`MCP server for ${skill.name} is already running`);
      return;
    }

    // TODO: Implement actual MCP server startup
    // const { spawn } = await import('child_process');
    // const mcpConfig = skill.config.mcp as McpServerConfig;
    //
    // const proc = spawn(mcpConfig.command, mcpConfig.args || [], {
    //   env: { ...process.env, ...mcpConfig.env },
    // });
    //
    // this.runningServers.set(skill.id, { process: proc, skill });

    log(`MCP server started for skill: ${skill.name}`);
  }

  /**
   * Stop an MCP server
   */
  async stopMcpServer(skillId: string): Promise<void> {
    const server = this.runningServers.get(skillId);
    if (!server) {
      return;
    }

    // TODO: Implement graceful shutdown
    // server.process.kill();

    this.runningServers.delete(skillId);
    log(`MCP server stopped for skill: ${server.skill.name}`);
  }

  /**
   * Stop all running MCP servers
   */
  async stopAllServers(): Promise<void> {
    for (const skillId of this.runningServers.keys()) {
      await this.stopMcpServer(skillId);
    }
  }

  stopStorageMonitoring(): void {
    this.stopStorageWatcher();
  }

  /**
   * Enable or disable a skill
   */
  setSkillEnabled(skillId: string, enabled: boolean): void {
    const skill = this.loadedSkills.get(skillId);
    if (skill) {
      skill.enabled = enabled;

      // Stop server if disabling an MCP skill
      if (!enabled && skill.type === 'mcp') {
        this.stopMcpServer(skillId);
      }
    }
  }

  /**
   * Get all loaded skills
   */
  getAllSkills(): Skill[] {
    return this.deduplicateSkills(Array.from(this.loadedSkills.values()));
  }

  /**
   * Save skill to database
   */
  saveSkill(skill: Skill): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO skills (id, name, description, type, enabled, config, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      skill.id,
      skill.name,
      skill.description || null,
      skill.type,
      skill.enabled ? 1 : 0,
      skill.config ? JSON.stringify(skill.config) : null,
      skill.createdAt
    );
  }

  /**
   * Delete a skill
   */
  deleteSkill(skillId: string): void {
    // Can't delete built-in skills
    const skill = this.loadedSkills.get(skillId);
    if (skill?.type === 'builtin') {
      throw new Error('Cannot delete built-in skills');
    }

    this.stopMcpServer(skillId);
    this.loadedSkills.delete(skillId);

    const stmt = this.db.prepare('DELETE FROM skills WHERE id = ?');
    stmt.run(skillId);
  }

  /**
   * List all skills with optional filters
   */
  async listSkills(filter?: {
    type?: 'builtin' | 'mcp' | 'custom';
    enabled?: boolean;
  }): Promise<Skill[]> {
    // Load global skills first to ensure they're in loadedSkills
    await this.loadGlobalSkills();

    let skills = this.deduplicateSkills(Array.from(this.loadedSkills.values()));

    if (filter) {
      if (filter.type !== undefined) {
        skills = skills.filter((s) => s.type === filter.type);
      }
      if (filter.enabled !== undefined) {
        skills = skills.filter((s) => s.enabled === filter.enabled);
      }
    }

    return skills;
  }

  async refreshSkills(): Promise<Skill[]> {
    this.clearSkillsBySource('project');
    this.clearSkillsBySource('global');
    for (const [skillId, skill] of this.loadedSkills.entries()) {
      if (skill.type === 'builtin') {
        this.loadedSkills.delete(skillId);
        this.skillPaths.delete(skillId);
      }
    }
    this.globalSkillsLoaded = false;
    this.loadedGlobalSkillsSignature = '';
    this.loadBuiltinSkills();
    await this.loadGlobalSkills();
    return this.listSkills();
  }

  private resolveSkillDirectory(skillId: string): string {
    const directPath = this.skillPaths.get(skillId);
    if (directPath) {
      return directPath;
    }

    if (skillId.startsWith('builtin-')) {
      const dirName = skillId.slice('builtin-'.length);
      validateSkillName(dirName);
      return path.join(this.getBuiltinSkillsPath(), dirName);
    }

    if (skillId.startsWith('global-')) {
      const dirName = skillId.slice('global-'.length);
      validateSkillName(dirName);
      return path.join(this.getGlobalSkillsPath(), dirName);
    }

    throw new Error(`Skill path not found for ${skillId}`);
  }

  async readSkillPrompt(skillId: string): Promise<{
    skillId: string;
    name: string;
    displayName?: string;
    description?: string;
    content: string;
    path: string;
    rootPath?: string;
    runtimeStatus?: Skill['runtimeStatus'];
    validation?: Skill['validation'];
    resources?: Skill['resources'];
  }> {
    await this.loadGlobalSkills();

    const skill = this.loadedSkills.get(skillId);
    if (!skill) {
      throw new Error(`Skill not found: ${skillId}`);
    }

    const skillDir = this.resolveSkillDirectory(skillId);
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) {
      throw new Error('This skill does not have an editable SKILL.md file');
    }

    return {
      skillId,
      name: skill.name,
      displayName: skill.displayName,
      description: skill.description,
      content: fs.readFileSync(skillMdPath, 'utf-8'),
      path: skillMdPath,
      rootPath: skill.rootPath || skillDir,
      runtimeStatus: skill.runtimeStatus,
      validation: skill.validation,
      resources: skill.resources,
    };
  }

  async readSkillResource(skillId: string, relativePath: string): Promise<SkillResourceDocument> {
    await this.loadGlobalSkills();
    const skill = this.loadedSkills.get(skillId);
    if (!skill) {
      throw new Error(`Skill not found: ${skillId}`);
    }

    const skillRoot = path.resolve(this.resolveSkillDirectory(skillId));
    if (!relativePath.trim() || path.isAbsolute(relativePath)) {
      throw new Error('Resource path is outside the skill directory');
    }
    const resourcePath = path.resolve(skillRoot, relativePath);
    if (!isPathWithinRoot(resourcePath, skillRoot)) {
      throw new Error('Resource path is outside the skill directory');
    }
    if (!fs.existsSync(resourcePath) || !fs.statSync(resourcePath).isFile()) {
      throw new Error(`Skill resource not found: ${relativePath}`);
    }

    const inspection = inspectSkillDirectory(skillRoot, skill.source || 'legacy');
    const normalizedPath = path.relative(skillRoot, resourcePath).replace(/\\/g, '/');
    const resource = inspection.resources.find((item) => item.relativePath === normalizedPath);
    if (!resource) {
      throw new Error(`Skill resource not found: ${relativePath}`);
    }
    if (resource.editable && resource.size > 1024 * 1024) {
      throw new Error('Text resource is too large to preview');
    }

    return {
      skillId,
      rootPath: skillRoot,
      ...resource,
      ...(resource.editable ? { content: fs.readFileSync(resourcePath, 'utf8') } : {}),
    };
  }

  async updateSkillPrompt(
    skillId: string,
    content: string
  ): Promise<{
    skillId: string;
    name: string;
    displayName?: string;
    description?: string;
    content: string;
    path: string;
    rootPath?: string;
    runtimeStatus?: Skill['runtimeStatus'];
    validation?: Skill['validation'];
    resources?: Skill['resources'];
  }> {
    await this.loadGlobalSkills();

    if (!this.loadedSkills.has(skillId)) {
      throw new Error(`Skill not found: ${skillId}`);
    }

    if (!content.trim()) {
      throw new Error('Skill prompt cannot be empty');
    }

    const skillDir = this.resolveSkillDirectory(skillId);
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) {
      throw new Error('This skill does not have an editable SKILL.md file');
    }

    const temporaryPath = `${skillMdPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(temporaryPath, content, 'utf-8');
      fs.renameSync(temporaryPath, skillMdPath);
    } finally {
      if (fs.existsSync(temporaryPath)) {
        fs.unlinkSync(temporaryPath);
      }
    }
    const metadata = this.getSkillMetadata(skillDir);
    if (metadata) {
      const current = this.loadedSkills.get(skillId);
      if (current) {
        current.name = metadata.name;
        current.description = metadata.description;
      }
    }

    if (skillId.startsWith('global-')) {
      this.invalidateGlobalSkillsCache();
      this.emitStorageEvent({ path: this.getGlobalSkillsPath(), reason: 'updated' });
    }

    return this.readSkillPrompt(skillId);
  }

  /**
   * Validate skill folder structure and SKILL.md
   */
  async validateSkillFolder(skillPath: string): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];

    // Check if path exists
    if (!fs.existsSync(skillPath)) {
      return { valid: false, errors: ['Path does not exist'] };
    }

    // Check if it's a directory
    const stat = fs.statSync(skillPath);
    if (!stat.isDirectory()) {
      return { valid: false, errors: ['Path is not a directory'] };
    }

    // Check for SKILL.md
    const skillMdPath = path.join(skillPath, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) {
      return { valid: false, errors: ['SKILL.md not found'] };
    }

    const inspection = inspectSkillDirectory(skillPath, 'global');
    errors.push(...inspection.validation.errors);

    return { valid: errors.length === 0, errors };
  }

  /**
   * Get skill metadata from SKILL.md file
   */
  getSkillMetadata(
    skillPath: string
  ): { name: string; description: string; category?: string } | null {
    const skillMdPath = path.join(skillPath, 'SKILL.md');

    if (!fs.existsSync(skillMdPath)) {
      return null;
    }

    try {
      const content = fs.readFileSync(skillMdPath, 'utf-8');

      // Limit regex matching to the YAML front-matter block (between --- markers)
      const frontMatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const frontMatter = frontMatterMatch ? frontMatterMatch[1] : content;

      const nameMatch = frontMatter.match(/name:\s*["']?([^"'\r\n]+)["']?/);
      const descMatch = frontMatter.match(/description:\s*["']?([^"'\r\n]+)["']?/);
      const categoryMatch = frontMatter.match(/category:\s*["']?([^"'\r\n]+)["']?/);

      if (!nameMatch || !descMatch) {
        return null;
      }

      const name = nameMatch[1].trim();
      validateSkillName(name);

      return {
        name,
        description: descMatch[1].trim(),
        category: categoryMatch?.[1]?.trim() || undefined,
      };
    } catch (error) {
      logError(`Failed to parse SKILL.md from ${skillPath}:`, error);
      return null;
    }
  }

  /**
   * Copy skill folder to global skills directory
   */
  private async copySkillToGlobal(sourcePath: string, skillName: string): Promise<string> {
    // Use app-specific skills directory to avoid conflicts with user settings
    const globalSkillsPath = this.getGlobalSkillsPath();

    // Ensure global skills directory exists
    if (!fs.existsSync(globalSkillsPath)) {
      fs.mkdirSync(globalSkillsPath, { recursive: true });
    }

    const targetPath = path.join(globalSkillsPath, skillName);

    // Copy directory recursively (caller should handle existing files)
    await this.copyDirectory(sourcePath, targetPath);

    log(`Copied skill from ${sourcePath} to ${targetPath}`);
    return targetPath;
  }

  /**
   * Recursively copy directory
   */
  private async copyDirectory(source: string, target: string): Promise<void> {
    // Remove dangling symlink at target before creating directory
    if (isDanglingSymlink(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        if (isDanglingSymlink(target)) throw new Error(`Cannot remove dangling symlink: ${target}`);
      }
    }
    if (!fs.existsSync(target)) {
      fs.mkdirSync(target, { recursive: true });
    }

    const files = fs.readdirSync(source);

    for (const file of files) {
      const sourcePath = path.join(source, file);
      const targetPath = path.join(target, file);
      const lstat = fs.lstatSync(sourcePath);

      if (lstat.isSymbolicLink()) {
        // Resolve symlink and check it stays within source directory
        let realTarget: string;
        try {
          realTarget = fs.realpathSync(sourcePath);
        } catch {
          logWarn(`[Skills] Skipping unresolvable symlink: ${sourcePath}`);
          continue;
        }
        if (!isPathWithinRoot(realTarget, source)) {
          logWarn(
            `[Skills] Skipping symlink escaping source directory: ${sourcePath} -> ${realTarget}`
          );
          continue;
        }
        // Copy the target content instead of recreating the symlink
        const realStat = fs.statSync(sourcePath);
        if (realStat.isDirectory()) {
          await this.copyDirectory(realTarget, targetPath);
        } else {
          fs.copyFileSync(sourcePath, targetPath);
        }
      } else if (lstat.isDirectory()) {
        await this.copyDirectory(sourcePath, targetPath);
      } else {
        fs.copyFileSync(sourcePath, targetPath);
      }
    }
  }

  private quoteSkillMetadata(value: string): string {
    return JSON.stringify(value.replace(/\r?\n/g, ' ').trim());
  }

  private sanitizeGeneratedSkillName(name: string, fallback: string): string {
    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
      .replace(/-+$/g, '');
    const fallbackSlug =
      fallback
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'custom-skill';
    const safeName =
      slug ||
      `${fallbackSlug}-${crypto.createHash('sha256').update(name).digest('hex').slice(0, 10)}`;
    validateSkillName(safeName);
    return safeName;
  }

  private sanitizeGeneratedDescription(description: string | undefined, fallback: string): string {
    const normalized = (description || fallback)
      .trim()
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 160)
      .trim();
    return normalized || fallback;
  }

  private sanitizeGeneratedCategory(category: string | undefined): string | undefined {
    const normalized = (category || '')
      .trim()
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 40)
      .trim();
    return normalized || undefined;
  }

  private applyCategoryToSkillMarkdown(content: string, category: string): string {
    const categoryLine = `category: ${this.quoteSkillMetadata(category)}`;
    const frontMatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!frontMatterMatch) {
      return ['---', categoryLine, '---', '', content].join('\n');
    }

    const frontMatter = frontMatterMatch[1];
    const nextFrontMatter = /\bcategory\s*:/m.test(frontMatter)
      ? frontMatter.replace(/category:\s*["']?[^"'\r\n]+["']?/, categoryLine)
      : `${frontMatter}\n${categoryLine}`;

    return content.replace(/^---\r?\n[\s\S]*?\r?\n---/, `---\n${nextFrontMatter}\n---`);
  }

  private writeCategoryToSkillMd(skillRoot: string, category: string | undefined): void {
    const normalized = this.sanitizeGeneratedCategory(category);
    if (!normalized) {
      return;
    }
    const skillMdPath = path.join(skillRoot, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) {
      return;
    }
    const content = fs.readFileSync(skillMdPath, 'utf8');
    fs.writeFileSync(skillMdPath, this.applyCategoryToSkillMarkdown(content, normalized), 'utf8');
  }

  private stripHtmlToText(content: string): string {
    return content
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractPageTitle(content: string): string | undefined {
    const titleMatch = content.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!titleMatch) {
      return undefined;
    }
    return this.stripHtmlToText(titleMatch[1]);
  }

  private parseGitHubSkillSource(source: string): GitHubSkillSource | null {
    const sshMatch = source.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i);
    if (sshMatch) {
      return {
        cloneUrl: `https://github.com/${sshMatch[1]}/${sshMatch[2].replace(/\.git$/i, '')}.git`,
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(source);
    } catch {
      return null;
    }

    if (!/^github\.com$/i.test(parsed.hostname)) {
      return null;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      return null;
    }

    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    const result: GitHubSkillSource = {
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
    };

    if ((parts[2] === 'tree' || parts[2] === 'blob') && parts.length > 4) {
      result.subPath = parts.slice(4).join(path.sep);
    }

    return result;
  }

  private findSkillDirectories(root: string, maxDepth = 5): string[] {
    const results: string[] = [];
    const ignored = new Set(['.git', 'node_modules', 'dist', 'build', 'release', '.next']);

    const walk = (dir: string, depth: number): void => {
      if (depth > maxDepth || results.length >= 50) {
        return;
      }
      if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
        results.push(dir);
        return;
      }

      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || ignored.has(entry.name)) {
          continue;
        }
        walk(path.join(dir, entry.name), depth + 1);
      }
    };

    walk(root, 0);
    return results;
  }

  private async installFromDiscoveredDirectory(root: string, category?: string): Promise<Skill[]> {
    if (fs.existsSync(path.join(root, 'SKILL.md'))) {
      this.writeCategoryToSkillMd(root, category);
      return [await this.installSkill(root)];
    }

    if (fs.existsSync(path.join(root, 'skills'))) {
      const result = await this.installPluginFromDirectory(root);
      const names = new Set(result.installedSkills.map((name) => name.toLowerCase()));
      const skills = await this.listSkills({ type: 'custom' });
      return skills.filter((skill) => names.has(skill.name.toLowerCase()));
    }

    const skillDirs = this.findSkillDirectories(root);
    if (skillDirs.length === 0) {
      throw new Error('No SKILL.md was found in the link target');
    }

    const installed: Skill[] = [];
    for (const skillDir of skillDirs) {
      this.writeCategoryToSkillMd(skillDir, category);
      installed.push(await this.installSkill(skillDir));
    }
    return installed;
  }

  async createSkillFromText(input: SkillCreateFromTextInput): Promise<SkillInstallOperationResult> {
    const sourceText = input.sourceText.trim();
    if (sourceText.length < 20) {
      throw new Error('SOP content is too short to create a useful skill');
    }

    const displayName = input.name.trim();
    const name = this.sanitizeGeneratedSkillName(displayName, 'custom-sop-skill');
    const description = this.sanitizeGeneratedDescription(
      input.description,
      `Follow the ${name} SOP and produce repeatable work outputs.`
    );
    const category = this.sanitizeGeneratedCategory(input.category);
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-text-'));
    const skillRoot = path.join(tempRoot, name);

    try {
      fs.mkdirSync(skillRoot, { recursive: true });
      fs.writeFileSync(
        path.join(skillRoot, 'SKILL.md'),
        [
          '---',
          `name: ${this.quoteSkillMetadata(name)}`,
          `description: ${this.quoteSkillMetadata(description)}`,
          ...(category ? [`category: ${this.quoteSkillMetadata(category)}`] : []),
          '---',
          '',
          '# Purpose',
          '',
          description,
          '',
          '# When to Use',
          '',
          `Use this skill when the user asks for work related to ${name}.`,
          '',
          '# Workflow',
          '',
          sourceText,
          '',
          '# Output Requirements',
          '',
          '- Follow the SOP above before answering.',
          '- Ask only for missing information that is required to complete the task.',
          '- Keep outputs structured, auditable, and easy for a business user to review.',
          '',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(skillRoot, 'skill.json'),
        JSON.stringify(
          {
            displayName,
            ...(category ? { category } : {}),
            aliases: [displayName],
          },
          null,
          2
        ),
        'utf8'
      );

      const skill = await this.installSkill(skillRoot);
      return {
        success: true,
        installedSkills: [skill],
        message: `Created skill: ${skill.name}`,
        sourceType: 'text',
      };
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }

  async installSkillFromUrl(input: SkillInstallFromUrlInput): Promise<SkillInstallOperationResult> {
    const sourceUrl = input.url.trim();
    if (!sourceUrl) {
      throw new Error('Skill URL cannot be empty');
    }

    const githubSource = this.parseGitHubSkillSource(sourceUrl);
    if (githubSource) {
      const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-github-'));
      const repoRoot = path.join(tempRoot, 'repo');
      try {
        await execFileAsync('git', ['clone', '--depth', '1', githubSource.cloneUrl, repoRoot], {
          timeout: 120000,
          maxBuffer: 1024 * 1024 * 10,
        });
        const candidateRoot = githubSource.subPath
          ? path.join(repoRoot, githubSource.subPath)
          : repoRoot;
        const installedSkills = await this.installFromDiscoveredDirectory(
          fs.existsSync(candidateRoot) ? candidateRoot : repoRoot,
          input.category
        );
        return {
          success: true,
          installedSkills,
          message: `Installed ${installedSkills.length} skill(s) from GitHub`,
          sourceType: 'github',
        };
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    }

    let parsed: URL;
    try {
      parsed = new URL(sourceUrl);
    } catch {
      throw new Error('Please enter a valid GitHub or web URL');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Only http and https URLs are supported');
    }

    const response = await fetch(parsed.toString());
    if (!response.ok) {
      throw new Error(`Failed to fetch URL: HTTP ${response.status}`);
    }
    const content = await response.text();
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-url-'));
    const looksLikeSkill = /^---\r?\n[\s\S]*?\bname\s*:/m.test(content);
    const importedRuntimeName = looksLikeSkill
      ? content.match(/^---\r?\n[\s\S]*?^name:\s*["']?([^"'\r\n]+)["']?/m)?.[1]?.trim()
      : undefined;
    const sourceDisplayName =
      input.name || this.extractPageTitle(content) || parsed.hostname.replace(/^www\./, '');
    const skillName = this.sanitizeGeneratedSkillName(
      importedRuntimeName || sourceDisplayName,
      'web-skill'
    );
    const skillRoot = path.join(tempRoot, skillName);

    try {
      fs.mkdirSync(skillRoot, { recursive: true });
      const category = this.sanitizeGeneratedCategory(input.category);
      fs.writeFileSync(
        path.join(skillRoot, 'SKILL.md'),
        looksLikeSkill
          ? category
            ? this.applyCategoryToSkillMarkdown(content, category)
            : content
          : [
              '---',
              `name: ${this.quoteSkillMetadata(skillName)}`,
              `description: ${this.quoteSkillMetadata(
                input.description || `Use guidance imported from ${parsed.hostname}.`
              )}`,
              ...(category ? [`category: ${this.quoteSkillMetadata(category)}`] : []),
              '---',
              '',
              '# Imported Guidance',
              '',
              this.stripHtmlToText(content).slice(0, 20000),
              '',
              '# Output Requirements',
              '',
              '- Use the imported guidance as the operating procedure for matching tasks.',
              '- Mention when the source page does not contain enough detail.',
              '',
            ].join('\n'),
        'utf8'
      );
      if (!looksLikeSkill || input.name) {
        fs.writeFileSync(
          path.join(skillRoot, 'skill.json'),
          JSON.stringify(
            {
              displayName: sourceDisplayName,
              aliases: [sourceDisplayName],
              ...(category ? { category } : {}),
            },
            null,
            2
          ),
          'utf8'
        );
      }

      const skill = await this.installSkill(skillRoot);
      return {
        success: true,
        installedSkills: [skill],
        message: `Installed skill: ${skill.name}`,
        sourceType: looksLikeSkill ? 'raw' : 'web',
      };
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }

  /**
   * Install a skill from a directory
   */
  async installSkill(skillPath: string): Promise<Skill> {
    const sourceInspection = inspectSkillDirectory(skillPath, 'global');
    const fixableIdentityErrors = new Set([
      'name must use lowercase letters, numbers, and hyphens',
      'name must match the parent directory',
    ]);
    if (
      sourceInspection.validation.errors.length > 0 &&
      sourceInspection.validation.errors.every((error) => fixableIdentityErrors.has(error))
    ) {
      const runtimeName = this.sanitizeGeneratedSkillName(
        sourceInspection.runtimeName,
        path.basename(skillPath)
      );
      const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-normalized-'));
      const normalizedRoot = path.join(tempRoot, runtimeName);
      try {
        await this.copyDirectory(skillPath, normalizedRoot);
        const promptPath = path.join(normalizedRoot, 'SKILL.md');
        const prompt = fs
          .readFileSync(promptPath, 'utf8')
          .replace(/(^---\r?\n[\s\S]*?^name:)\s*["']?[^"'\r\n]+["']?/m, `$1 ${runtimeName}`);
        fs.writeFileSync(promptPath, prompt, 'utf8');

        const manifestPath = path.join(normalizedRoot, 'skill.json');
        let manifest: Record<string, unknown> = {};
        if (fs.existsSync(manifestPath)) {
          try {
            manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
          } catch {
            manifest = {};
          }
        }
        const aliases = new Set(
          Array.isArray(manifest.aliases)
            ? manifest.aliases.filter((item): item is string => typeof item === 'string')
            : []
        );
        aliases.add(sourceInspection.displayName);
        fs.writeFileSync(
          manifestPath,
          JSON.stringify(
            {
              ...manifest,
              displayName:
                typeof manifest.displayName === 'string'
                  ? manifest.displayName
                  : sourceInspection.displayName,
              aliases: [...aliases],
              ...(sourceInspection.category ? { category: sourceInspection.category } : {}),
            },
            null,
            2
          ),
          'utf8'
        );
        return await this.installSkill(normalizedRoot);
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    }

    // Validate skill folder
    const validation = await this.validateSkillFolder(skillPath);
    if (!validation.valid) {
      throw new Error(`Invalid skill folder: ${validation.errors.join(', ')}`);
    }

    // Get skill metadata
    const metadata = this.getSkillMetadata(skillPath);
    if (!metadata) {
      throw new Error('Failed to read skill metadata from SKILL.md');
    }

    // Validate skill name is safe for filesystem operations
    validateSkillName(metadata.name);

    // Load global skills to check for existing
    await this.loadGlobalSkills();

    // Check if skill with same name already exists in global directory
    // Use app-specific skills directory to avoid conflicts with user settings
    const globalSkillsPath = this.getGlobalSkillsPath();
    const targetPath = path.join(globalSkillsPath, metadata.name);

    const normalizedSkillName = metadata.name.toLowerCase();
    for (const [skillId, skill] of this.loadedSkills.entries()) {
      if (skill.name.toLowerCase() === normalizedSkillName) {
        this.loadedSkills.delete(skillId);
        log(`Removing existing skill: ${skill.name} (${skillId})`);
      }
    }

    if (isDanglingSymlink(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
        log(`Removed dangling symlink at: ${targetPath}`);
      } catch {
        if (isDanglingSymlink(targetPath))
          throw new Error(`Cannot remove dangling symlink: ${targetPath}`);
      }
    } else if (fs.existsSync(targetPath)) {
      // Delete existing directory
      fs.rmSync(targetPath, { recursive: true, force: true });
      log(`Deleted existing skill directory: ${targetPath}`);
    }

    // Copy skill to global directory
    await this.copySkillToGlobal(skillPath, metadata.name);

    // Reload from global directory and return canonical global skill entry.
    this.invalidateGlobalSkillsCache();
    const globalSkills = await this.loadGlobalSkills();
    const installedSkill = globalSkills.find(
      (skill) => skill.name.toLowerCase() === normalizedSkillName
    );

    if (!installedSkill) {
      throw new Error(`Installed skill not found after reload: ${metadata.name}`);
    }

    // Save canonical skill entry (stable id: global-<folderName>)
    this.saveSkill(installedSkill);

    log(`Installed skill: ${installedSkill.name} (${installedSkill.id})`);
    return installedSkill;
  }

  private deduplicateSkills(skills: Skill[]): Skill[] {
    const byName = new Map<string, Skill>();

    for (const skill of skills) {
      // Legacy/database records can be incomplete. Do not let one malformed
      // skill prevent the desktop application from creating its main window.
      const runtimeName = typeof skill.name === 'string' ? skill.name.trim() : '';
      if (!runtimeName) {
        logWarn(`[Skills] Skipping skill with missing runtime name: ${skill.id}`);
        continue;
      }
      const key = runtimeName.toLowerCase();
      const existing = byName.get(key);

      if (!existing) {
        byName.set(key, skill);
        continue;
      }

      if (this.getSkillPriority(skill) > this.getSkillPriority(existing)) {
        byName.set(key, skill);
      }
    }

    return Array.from(byName.values());
  }

  private getSkillPriority(skill: Skill): number {
    if (skill.id.startsWith('global-')) return 4;
    if (skill.id.startsWith('project-')) return 3;
    if (skill.type !== 'builtin') return 2;
    return 1;
  }

  async validatePluginFolder(
    pluginRootPath: string
  ): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];

    if (!fs.existsSync(pluginRootPath)) {
      return { valid: false, errors: ['Path does not exist'] };
    }

    const stat = fs.statSync(pluginRootPath);
    if (!stat.isDirectory()) {
      return { valid: false, errors: ['Path is not a directory'] };
    }

    const skillsRootPath = path.join(pluginRootPath, 'skills');
    if (!fs.existsSync(skillsRootPath) || !fs.statSync(skillsRootPath).isDirectory()) {
      errors.push('Plugin has no installable skills');
      return { valid: false, errors };
    }

    const entries = fs.readdirSync(skillsRootPath, { withFileTypes: true });
    const hasInstallableSkill = entries.some((entry) => {
      if (!entry.isDirectory()) return false;
      const skillMdPath = path.join(skillsRootPath, entry.name, 'SKILL.md');
      return fs.existsSync(skillMdPath);
    });

    if (!hasInstallableSkill) {
      errors.push('Plugin has no installable skills');
    }

    return { valid: errors.length === 0, errors };
  }

  async installPluginFromDirectory(pluginRootPath: string): Promise<PluginInstallResult> {
    const validation = await this.validatePluginFolder(pluginRootPath);
    if (!validation.valid) {
      throw new Error(`Invalid plugin folder: ${validation.errors.join(', ')}`);
    }

    const pluginJsonPath = path.join(pluginRootPath, '.claude-plugin', 'plugin.json');
    let pluginName = path.basename(pluginRootPath);
    try {
      const manifest = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8')) as PluginManifest;
      pluginName = manifest.name?.trim() || pluginName;
    } catch {
      // ignore, fallback to directory name
    }

    const skillsRootPath = path.join(pluginRootPath, 'skills');
    if (!fs.existsSync(skillsRootPath) || !fs.statSync(skillsRootPath).isDirectory()) {
      throw new Error('Plugin has no installable skills');
    }

    const entries = fs.readdirSync(skillsRootPath, { withFileTypes: true });
    const skillDirs = entries.filter((entry) => entry.isDirectory());
    if (skillDirs.length === 0) {
      throw new Error('Plugin has no installable skills');
    }

    const result: PluginInstallResult = {
      pluginName,
      installedSkills: [],
      skippedSkills: [],
      errors: [],
    };

    for (const skillDir of skillDirs) {
      const skillFolderPath = path.join(skillsRootPath, skillDir.name);
      const skillMdPath = path.join(skillFolderPath, 'SKILL.md');

      if (!fs.existsSync(skillMdPath)) {
        result.skippedSkills.push(skillDir.name);
        continue;
      }

      try {
        const installedSkill = await this.installSkill(skillFolderPath);
        result.installedSkills.push(installedSkill.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(`${skillDir.name}: ${message}`);
      }
    }

    if (result.installedSkills.length === 0 && result.errors.length > 0) {
      throw new Error(`Failed to install plugin skills: ${result.errors.join('; ')}`);
    }

    if (result.installedSkills.length === 0) {
      throw new Error('Plugin has no installable skills');
    }

    log(`Installed plugin skills: ${pluginName} (${result.installedSkills.length} skills)`);
    return result;
  }

  /**
   * Uninstall a skill (delete from filesystem and database)
   */
  async uninstallSkill(skillId: string): Promise<void> {
    const skill = this.loadedSkills.get(skillId);

    if (!skill) {
      throw new Error('Skill not found');
    }

    // Can't delete built-in skills
    if (skill.type === 'builtin') {
      throw new Error('Cannot delete built-in skills');
    }

    // Stop MCP server if running
    await this.stopMcpServer(skillId);

    // Remove from filesystem (only for custom skills in global directory)
    if (skill.type === 'custom') {
      // Validate skill name before using it in path construction
      validateSkillName(skill.name);

      // Use app-specific skills directory to avoid conflicts with user settings
      const globalSkillsPath = this.getGlobalSkillsPath();
      const skillDir = path.join(globalSkillsPath, skill.name);

      if (fs.existsSync(skillDir)) {
        fs.rmSync(skillDir, { recursive: true, force: true });
        log(`Deleted skill directory: ${skillDir}`);
      }
    }

    // Remove from loaded skills
    this.loadedSkills.delete(skillId);
    this.invalidateGlobalSkillsCache();

    // Delete from database
    const stmt = this.db.prepare('DELETE FROM skills WHERE id = ?');
    stmt.run(skillId);

    log(`Uninstalled skill: ${skill.name} (${skillId})`);
  }
}

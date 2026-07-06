import { useState } from 'react';
import { CheckCircle, Copy, KeyRound, Loader2, LockKeyhole } from 'lucide-react';
import type { LicenseStatus } from '../types';

interface ActivationViewProps {
  status: LicenseStatus;
  onActivated: (status: LicenseStatus) => void;
}

export function ActivationView({ status, onActivated }: ActivationViewProps) {
  const [licenseKey, setLicenseKey] = useState('');
  const [isActivating, setIsActivating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(status.error || '');

  async function copyMachineCode() {
    await navigator.clipboard.writeText(status.machineCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function activate() {
    const normalizedKey = licenseKey.trim();
    if (!normalizedKey) {
      setError('请先粘贴授权码');
      return;
    }
    setIsActivating(true);
    setError('');
    try {
      const result = await window.electronAPI.license.activate(normalizedKey);
      if (!result.success) {
        setError(result.error || result.status.error || '激活失败');
        return;
      }
      onActivated(result.status);
    } catch (activationError) {
      setError(activationError instanceof Error ? activationError.message : '激活失败');
    } finally {
      setIsActivating(false);
    }
  }

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-6 py-10">
        <div className="rounded-[2rem] border border-border-subtle bg-surface/95 p-7 shadow-soft">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent">
              <LockKeyhole className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-muted">
                授权激活
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-text-primary">
                阿拉丁智能系统需要授权后使用
              </h1>
              <p className="mt-3 text-sm leading-6 text-text-secondary">
                这台电脑还没有激活。请把下面的机器码发给授权管理员，管理员会返回一个只适用于本机的授权码。
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-border bg-background/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-text-muted">本机机器码</p>
                <p className="mt-2 break-all font-mono text-sm text-text-primary">
                  {status.machineCode}
                </p>
              </div>
              <button
                onClick={copyMachineCode}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm text-text-secondary transition-colors hover:border-accent hover:text-accent"
              >
                {copied ? <CheckCircle className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>

          <div className="mt-5">
            <label className="text-sm font-medium text-text-primary">授权码</label>
            <textarea
              value={licenseKey}
              onChange={(event) => setLicenseKey(event.target.value)}
              placeholder="粘贴 YUMA-LIC-v1... 授权码"
              rows={5}
              className="mt-2 w-full resize-none rounded-2xl border border-border bg-background/80 px-4 py-3 font-mono text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
            />
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-error/20 bg-error/10 px-4 py-3 text-sm text-error">
              {error}
            </div>
          )}

          <button
            onClick={activate}
            disabled={isActivating}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isActivating ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            激活并进入系统
          </button>

          <p className="mt-4 text-xs leading-5 text-text-muted">
            提示：安装包可以被复制，但没有与你这台电脑匹配的授权码时，应用不会进入主界面。
          </p>
        </div>
      </div>
    </main>
  );
}

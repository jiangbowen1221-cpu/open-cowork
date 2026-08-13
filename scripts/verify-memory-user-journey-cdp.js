#!/usr/bin/env node

const WebSocket = require('ws');

const port = Number(process.argv[2] || 9223);
const title = `Memory 验收 ${Date.now()}`;
let socket;
let assetId = null;

async function waitFor(check, label, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ''}`);
}

async function connect() {
  const targets = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) return null;
    const items = await response.json();
    return items.length ? items : null;
  }, 'Electron CDP target');
  const target = targets.find((item) => item.type === 'page');
  if (!target?.webSocketDebuggerUrl) throw new Error('Electron page target not found');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });

  let sequence = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    if (!message.id) return;
    const callback = pending.get(message.id);
    if (!callback) return;
    pending.delete(message.id);
    clearTimeout(callback.timer);
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, 15_000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  return async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text ||
          'Renderer evaluation failed'
      );
    }
    return result.result?.value;
  };
}

async function main() {
  const evaluate = await connect();
  await waitFor(
    () => evaluate("document.readyState === 'complete' && Boolean(window.electronAPI?.memory)"),
    'renderer memory bridge'
  );

  try {
    const created = await evaluate(`window.electronAPI.memory.createAsset(${JSON.stringify({
      externalKey: `cdp-acceptance:${title}`,
      type: 'persona',
      level: 'L3',
      scope: 'private',
      ownerId: 'local-user',
      title,
      content: '先给结论，再给原因；使用中文回答。',
      summary: '真实 Electron 验收创建的回答偏好',
      confidence: 1,
      sensitivity: 'internal',
      sourceRefs: [
        {
          kind: 'manual',
          id: 'cdp-acceptance-source',
          label: 'Memory 用户价值验收',
          excerpt: '用户明确要求先给结论，再给原因。',
        },
      ],
      tags: ['acceptance'],
      changeReason: '真实 Electron Memory 验收',
    })})`);
    assetId = created.id;
    if (!assetId || created.currentVersion !== 1) throw new Error('Asset creation did not persist');

    await evaluate(`(() => {
      const memoryButton = document.querySelector('button[aria-label="打开记忆中心"]') ||
        [...document.querySelectorAll('button')].find((button) => button.innerText.includes('记忆中心'));
      if (memoryButton && !document.querySelector('[aria-label="记忆中心栏目"]')) memoryButton.click();
      return true;
    })()`);
    await waitFor(
      () => evaluate('Boolean(document.querySelector(\'[aria-label="记忆中心栏目"]\'))'),
      'Memory Center'
    );
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('[aria-label="记忆中心栏目"] button')]
        .find((item) => item.innerText.includes('我的记忆'));
      button?.click();
      return Boolean(button);
    })()`);
    await waitFor(
      () =>
        evaluate(
          `document.querySelector('[aria-label="记忆中心栏目"] [aria-current="page"]')?.innerText.includes('我的记忆')`
        ),
      'My Memory section'
    );
    await evaluate(`(() => {
      const input = document.querySelector('input[placeholder="搜索内容、来源或标签"]');
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(title)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await waitFor(
      () => evaluate(`Boolean(document.querySelector('[data-memory-asset="${assetId}"]'))`),
      'created memory in UI'
    );
    await evaluate(`document.querySelector('[data-memory-asset="${assetId}"]').click()`);
    await waitFor(
      () =>
        evaluate(
          `document.body.innerText.includes('Memory 用户价值验收') && document.body.innerText.includes('用户明确要求先给结论')`
        ),
      'visible memory provenance'
    );

    const updated = await evaluate(
      `window.electronAPI.memory.updateAsset(${JSON.stringify(assetId)}, ${JSON.stringify({
        content: '先给三条要点，再展开；使用中文回答。',
        summary: '用户纠正后的回答偏好',
        changeReason: '验收用户纠正立即生效',
      })})`
    );
    if (updated.currentVersion !== 2) throw new Error('Asset update did not create version 2');
    const versions = await evaluate(
      `window.electronAPI.memory.listAssetVersions(${JSON.stringify(assetId)})`
    );
    if (versions.length !== 2 || versions[0].version !== 2) {
      throw new Error('Version history is incomplete');
    }

    const rolledBack = await evaluate(
      `window.electronAPI.memory.rollbackAsset(${JSON.stringify(assetId)}, 1)`
    );
    if (!rolledBack.content.includes('先给结论') || rolledBack.currentVersion !== 3) {
      throw new Error('Rollback did not restore version 1 as a new version');
    }

    await evaluate(`window.electronAPI.memory.setAssetLocked(${JSON.stringify(assetId)}, true)`);
    const lockedUpdate = await evaluate(`window.electronAPI.memory
      .updateAsset(${JSON.stringify(assetId)}, { content: 'Auto Dream 不得覆盖' })
      .then(() => ({ rejected: false }))
      .catch((error) => ({ rejected: true, message: error.message }))`);
    if (!lockedUpdate.rejected || !/locked/i.test(lockedUpdate.message)) {
      throw new Error('Locked asset accepted an update');
    }

    await evaluate(`window.electronAPI.memory.setAssetLocked(${JSON.stringify(assetId)}, false)`);
    await evaluate(
      `window.electronAPI.memory.forgetAsset(${JSON.stringify(assetId)}, '真实 Electron 遗忘验收')`
    );
    const activeAfterForget = await evaluate(
      `window.electronAPI.memory.listAssets({ search: ${JSON.stringify(title)} })`
    );
    const forgottenAfterForget = await evaluate(
      `window.electronAPI.memory.listAssets({ search: ${JSON.stringify(title)}, includeForgotten: true })`
    );
    if (activeAfterForget.length !== 0 || forgottenAfterForget[0]?.status !== 'forgotten') {
      throw new Error('Forgotten asset remained active or became invisible to governance');
    }

    const restored = await evaluate(
      `window.electronAPI.memory.restoreAsset(${JSON.stringify(assetId)})`
    );
    if (restored.status !== 'active') throw new Error('Forgotten asset was not restored');

    await evaluate(
      `window.electronAPI.memory.forgetAsset(${JSON.stringify(assetId)}, '准备永久清除验收')`
    );
    await evaluate(
      `window.electronAPI.memory.purgeAsset(${JSON.stringify(assetId)}, ${JSON.stringify(title)}, '验收完成后清理')`
    );
    const afterPurge = await evaluate(
      `window.electronAPI.memory.getAsset(${JSON.stringify(assetId)})`
    );
    if (afterPurge !== null) throw new Error('Purged asset still exists');
    assetId = null;

    console.log(
      JSON.stringify(
        {
          passed: true,
          port,
          checks: [
            'create-and-visible-in-ui',
            'source-provenance',
            'edit-and-version',
            'rollback',
            'lock-rejects-update',
            'forget-hides-from-recall',
            'restore',
            'purge-and-cleanup',
          ],
        },
        null,
        2
      )
    );
  } finally {
    if (assetId) {
      try {
        const existing = await evaluate(
          `window.electronAPI.memory.getAsset(${JSON.stringify(assetId)})`
        );
        if (existing) {
          if (existing.locked) {
            await evaluate(
              `window.electronAPI.memory.setAssetLocked(${JSON.stringify(assetId)}, false)`
            );
          }
          if (existing.status !== 'forgotten') {
            await evaluate(
              `window.electronAPI.memory.forgetAsset(${JSON.stringify(assetId)}, '验收异常清理')`
            );
          }
          await evaluate(
            `window.electronAPI.memory.purgeAsset(${JSON.stringify(assetId)}, ${JSON.stringify(title)}, '验收异常清理')`
          );
        }
      } catch (error) {
        console.warn(`[verify-memory-user-journey] Cleanup failed: ${error.message}`);
      }
    }
    socket?.terminate();
  }
}

main().catch((error) => {
  console.error(`[verify-memory-user-journey] ${error.stack || error.message}`);
  process.exit(1);
});

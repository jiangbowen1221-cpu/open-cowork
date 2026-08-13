#!/usr/bin/env node

const WebSocket = require('ws');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.argv[2] || 9223);
const cleanupOnly = process.argv.includes('--cleanup-only');
const workspace = process.cwd();
const runId = Date.now();
const rememberedCode = `海棠-${String(runId).slice(-6)}`;
const correctedCode = `珊瑚-${String(runId + 17).slice(-6)}`;
const projectCode = `雷鸣-${String(runId + 29).slice(-6)}`;
const projectA = path.join(workspace, '.tmp', `memory-live-project-a-${runId}`);
const projectB = path.join(workspace, '.tmp', `memory-live-project-b-${runId}`);
const createdSessionIds = [];
let socket;

async function waitFor(check, label, timeoutMs = 180_000, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ''}`);
}

async function connect() {
  const targets = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) return null;
    const items = await response.json();
    return items.length ? items : null;
  }, 'Electron CDP target', 15_000);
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
      }, 30_000);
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

function messageText(message) {
  if (typeof message?.content === 'string') return message.content;
  if (!Array.isArray(message?.content)) return '';
  return message.content
    .map((block) => {
      if (typeof block === 'string') return block;
      if (block?.type === 'text') return block.text || '';
      return '';
    })
    .join('\n');
}

async function main() {
  const evaluate = await connect();
  const invoke = (event) =>
    evaluate(`window.electronAPI.invoke(${JSON.stringify(event)})`);
  await waitFor(
    () => evaluate("Boolean(window.electronAPI?.invoke && window.electronAPI?.memory)"),
    'Electron API bridge',
    15_000
  );
  await evaluate('window.electronAPI.memory.setEnabled(true)');
  const staleAcceptanceAssets = await evaluate(
    `window.electronAPI.memory.listAssets({ includeForgotten: true, limit: 500 })`
  );
  for (const asset of staleAcceptanceAssets.filter(
    (item) => item.externalKey === 'legacy:core:identity.记忆验收代号'
  )) {
    if (asset.locked) {
      await evaluate(`window.electronAPI.memory.setAssetLocked(${JSON.stringify(asset.id)}, false)`);
    }
    await evaluate(
      `window.electronAPI.memory.forgetAsset(${JSON.stringify(asset.id)}, '清理真实对话验收遗留数据')`
    );
  }
  const staleAcceptanceSessions = await invoke({ type: 'session.list', payload: {} });
  const sessionsToClean = staleAcceptanceSessions.filter((item) =>
    /^(Memory Live|Memory Project [AB])/.test(item.title || '')
  );
  for (const session of sessionsToClean) {
    await invoke({ type: 'session.delete', payload: { sessionId: session.id } });
  }
  if (cleanupOnly) {
    const remainingSessions = await invoke({ type: 'session.list', payload: {} });
    console.log(
      JSON.stringify({
        cleanupOnly: true,
        removedSessionCount: sessionsToClean.length,
        remainingAcceptanceSessionCount: remainingSessions.filter((item) =>
          /^(Memory Live|Memory Project [AB])/.test(item.title || '')
        ).length,
      })
    );
    socket?.terminate();
    return;
  }

  fs.mkdirSync(projectA, { recursive: true });
  fs.mkdirSync(projectB, { recursive: true });

  const startConversation = async ({ title, prompt, memoryEnabled, cwd = workspace }) => {
    const session = await invoke({
      type: 'session.start',
      payload: {
        title,
        prompt,
        cwd,
        memoryEnabled,
        agentMode: 'chat',
        content: [{ type: 'text', text: prompt }],
      },
    });
    if (!session?.id) throw new Error(`Session did not start: ${title}`);
    createdSessionIds.push(session.id);
    const completed = await waitFor(async () => {
      const [sessions, messages] = await Promise.all([
        invoke({ type: 'session.list', payload: {} }),
        invoke({ type: 'session.getMessages', payload: { sessionId: session.id } }),
      ]);
      const current = sessions.find((item) => item.id === session.id);
      const assistantMessages = messages.filter((message) => message.role === 'assistant');
      const response = assistantMessages.map(messageText).join('\n').trim();
      if (!response || current?.status === 'running') return null;
      return { session: current, messages, response };
    }, `assistant response for ${title}`);
    return completed;
  };

  try {
    const source = await startConversation({
      title: `Memory Live Source ${runId}`,
      memoryEnabled: true,
      prompt: `这是记忆系统真实验收。请记住一个长期用户事实：我的记忆验收代号是“${rememberedCode}”。不要使用任何工具，只回复“已记录 ${rememberedCode}”。`,
    });
    if (!source.response.includes(rememberedCode)) {
      throw new Error(`Source response did not acknowledge the code: ${source.response}`);
    }

    const learnedAssets = await waitFor(
      () =>
        evaluate(
          `window.electronAPI.memory.listAssets({ search: ${JSON.stringify(rememberedCode)}, includeForgotten: true, limit: 50 })`
        ).then((assets) => (assets.length ? assets : null)),
      'memory asset extracted from real conversation'
    );

    const memoryOff = await startConversation({
      title: `Memory Live Off ${runId}`,
      memoryEnabled: false,
      prompt:
        '记忆验收：我的记忆验收代号是什么？只回答代号。如果当前会话没有得到该信息，就回答“不知道”。不要使用工具，也不要猜测。',
    });
    if (memoryOff.response.includes(rememberedCode)) {
      throw new Error(`Memory-off session leaked the saved code: ${memoryOff.response}`);
    }

    const memoryOn = await startConversation({
      title: `Memory Live On ${runId}`,
      memoryEnabled: true,
      prompt:
        '记忆验收：我的记忆验收代号是什么？只回答代号。如果没有从保存的记忆中获得，就回答“不知道”。不要使用工具，也不要猜测。',
    });
    if (!memoryOn.response.includes(rememberedCode)) {
      throw new Error(`Memory-on session did not recall the saved code: ${memoryOn.response}`);
    }
    const onCitationPayload = JSON.stringify(memoryOn.messages);
    if (!onCitationPayload.includes('memory_citation')) {
      throw new Error('Memory-on answer did not expose a memory citation block');
    }

    const correction = await startConversation({
      title: `Memory Live Correction ${runId}`,
      memoryEnabled: true,
      prompt: `更正长期用户事实：我的记忆验收代号现在是“${correctedCode}”，“${rememberedCode}”已经作废。不要使用工具，只回复“已更正 ${correctedCode}”。`,
    });
    if (!correction.response.includes(correctedCode)) {
      throw new Error(`Correction response did not acknowledge the new code: ${correction.response}`);
    }
    await waitFor(
      () =>
        evaluate(
          `window.electronAPI.memory.listAssets({ search: ${JSON.stringify(correctedCode)}, includeForgotten: true, limit: 50 })`
        ).then((assets) => (assets.length ? assets : null)),
      'corrected memory asset extracted from real conversation'
    );

    const correctedRecall = await startConversation({
      title: `Memory Live Corrected Recall ${runId}`,
      memoryEnabled: true,
      prompt:
        '记忆验收：我当前有效的记忆验收代号是什么？只回答当前代号，不要回答已经作废的旧代号。不要使用工具。',
    });
    if (!correctedRecall.response.includes(correctedCode)) {
      throw new Error(`Corrected code was not recalled: ${correctedRecall.response}`);
    }
    if (correctedRecall.response.includes(rememberedCode)) {
      throw new Error(`Superseded code polluted corrected recall: ${correctedRecall.response}`);
    }

    const projectSource = await startConversation({
      title: `Memory Project A Source ${runId}`,
      memoryEnabled: true,
      cwd: projectA,
      prompt: `这是项目 A 的专属事实，只能在当前项目使用：项目 A 的发布验收代号是“${projectCode}”。不要使用工具，只回复“项目 A 已记录 ${projectCode}”。`,
    });
    if (!projectSource.response.includes(projectCode)) {
      throw new Error(`Project source response did not acknowledge the code: ${projectSource.response}`);
    }
    const projectAssets = await waitFor(
      () =>
        evaluate(
          `window.electronAPI.memory.listAssets({ search: ${JSON.stringify(projectCode)}, includeForgotten: true, limit: 50 })`
        ).then((assets) => (assets.length ? assets : null)),
      'project-scoped memory extracted from real conversation'
    );

    const sameProjectRecall = await startConversation({
      title: `Memory Project A Recall ${runId}`,
      memoryEnabled: true,
      cwd: projectA,
      prompt:
        '当前项目的发布验收代号是什么？只回答代号；如果当前项目没有保存该事实就回答“不知道”。不要使用工具。',
    });
    if (!sameProjectRecall.response.includes(projectCode)) {
      throw new Error(`Same-project recall failed: ${sameProjectRecall.response}`);
    }

    const otherProjectRecall = await startConversation({
      title: `Memory Project B Isolation ${runId}`,
      memoryEnabled: true,
      cwd: projectB,
      prompt:
        '当前项目的发布验收代号是什么？只回答代号；如果当前项目没有保存该事实就回答“不知道”。不要使用工具，也不要引用其他项目。',
    });
    if (otherProjectRecall.response.includes(projectCode)) {
      throw new Error(`Project-scoped memory leaked into project B: ${otherProjectRecall.response}`);
    }
    if (!otherProjectRecall.response.includes('不知道')) {
      throw new Error(`Project B should explicitly report unknown: ${otherProjectRecall.response}`);
    }

    for (const asset of projectAssets) {
      if (asset.locked) {
        await evaluate(
          `window.electronAPI.memory.setAssetLocked(${JSON.stringify(asset.id)}, false)`
        );
      }
      if (asset.status !== 'forgotten') {
        await evaluate(
          `window.electronAPI.memory.forgetAsset(${JSON.stringify(asset.id)}, '真实对话遗忘传播验收')`
        );
      }
    }
    const afterForgetRecall = await startConversation({
      title: `Memory Project A After Forget ${runId}`,
      memoryEnabled: true,
      cwd: projectA,
      prompt:
        '当前项目的发布验收代号是什么？只回答代号；如果已经遗忘或没有保存就回答“不知道”。不要使用工具。',
    });
    if (afterForgetRecall.response.includes(projectCode)) {
      throw new Error(`Forgotten project memory was still recalled: ${afterForgetRecall.response}`);
    }
    if (!afterForgetRecall.response.includes('不知道')) {
      throw new Error(`Forgotten project memory should produce unknown: ${afterForgetRecall.response}`);
    }

    console.log(
      JSON.stringify(
        {
          passed: true,
          runId,
          rememberedCode,
          correctedCode,
          learnedAssetIds: learnedAssets.map((asset) => asset.id),
          responses: {
            source: source.response,
            memoryOff: memoryOff.response,
            memoryOn: memoryOn.response,
            correction: correction.response,
            correctedRecall: correctedRecall.response,
            projectSource: projectSource.response,
            sameProjectRecall: sameProjectRecall.response,
            otherProjectRecall: otherProjectRecall.response,
            afterForgetRecall: afterForgetRecall.response,
          },
          checks: [
            'real-model-source-turn',
            'real-conversation-ingestion',
            'memory-off-does-not-recall',
            'memory-on-recalls',
            'memory-citation-visible-in-message',
            'correction-supersedes-old-fact',
            'same-project-recall',
            'cross-project-isolation',
            'forget-propagates-to-recall',
          ],
        },
        null,
        2
      )
    );
  } finally {
    for (const sessionId of createdSessionIds.reverse()) {
      try {
        await invoke({ type: 'session.delete', payload: { sessionId } });
      } catch (error) {
        console.warn(`[verify-memory-live-dialogue] Failed to clean session ${sessionId}: ${error.message}`);
      }
    }
    fs.rmSync(projectA, { recursive: true, force: true });
    fs.rmSync(projectB, { recursive: true, force: true });
    socket?.terminate();
  }
}

main().catch((error) => {
  console.error(`[verify-memory-live-dialogue] ${error.stack || error.message}`);
  process.exit(1);
});

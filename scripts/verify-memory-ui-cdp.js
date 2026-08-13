#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const WebSocket = require('ws');

const port = Number(process.argv[2] || 9223);
const outputPath = path.resolve(
  process.argv[3] || path.join('.tmp', 'memory-center-ui-verification.png')
);

async function waitFor(check, label, timeoutMs = 7_500) {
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

async function main() {
  const targets = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) return null;
    const items = await response.json();
    return items.length ? items : null;
  }, 'Electron CDP target');
  const target = targets.find((item) => item.type === 'page');
  if (!target?.webSocketDebuggerUrl) throw new Error('Electron page target not found');

  const socket = new WebSocket(target.webSocketDebuggerUrl);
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
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, 10_000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || 'Renderer evaluation failed');
    }
    return result.result?.value;
  };
  const clickText = async (text) => {
    const clicked = await evaluate(`(() => {
      const root = document.querySelector('[aria-label="记忆中心栏目"]');
      const button = [...(root?.querySelectorAll('button') || [])]
        .find((item) => item.innerText.includes(${JSON.stringify(text)}));
      if (!button) return false;
      button.click();
      return true;
    })()`);
    if (!clicked) throw new Error(`Memory section button not found: ${text}`);
  };
  const waitForText = (text) =>
    waitFor(
      () => evaluate(`document.body?.innerText.includes(${JSON.stringify(text)})`),
      `UI text ${text}`
    );
  const waitForSection = (text) =>
    waitFor(
      () =>
        evaluate(
          `document.querySelector('[aria-label="记忆中心栏目"] [aria-current="page"]')?.innerText.includes(${JSON.stringify(text)})`
        ),
      `Memory section ${text}`
    );

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.reload', { ignoreCache: true });
  await waitFor(
    () => evaluate("document.readyState === 'complete' && Boolean(window.electronAPI?.memory)"),
    'renderer and preload bridge'
  );
  await waitFor(
    () => evaluate("Boolean(document.body?.innerText.trim() && document.querySelector('button'))"),
    'renderer application shell'
  );

  const opened = await evaluate(`(() => {
    if (document.querySelector('[aria-label="记忆中心栏目"]')) return true;
    const button = document.querySelector('button[aria-label="打开记忆中心"]') ||
      [...document.querySelectorAll('button')].find((item) => item.innerText.includes('记忆中心'));
    if (!button) return false;
    button.click();
    return true;
  })()`);
  if (!opened) {
    const diagnostics = await evaluate(`({
      body: document.body?.innerText.slice(0, 1000) || '',
      buttons: [...document.querySelectorAll('button')].map((button) => ({
        text: button.innerText,
        ariaLabel: button.getAttribute('aria-label'),
        title: button.getAttribute('title')
      })).slice(0, 50)
    })`);
    throw new Error(`Memory Center navigation entry not found: ${JSON.stringify(diagnostics)}`);
  }
  await waitFor(
    () => evaluate('Boolean(document.querySelector(\'[aria-label="记忆中心栏目"]\'))'),
    'Memory Center'
  );
  await waitForText('可追溯、可回滚、可遗忘');
  console.log('[verify-memory-ui] Memory Center opened');
  await clickText('总览');
  await waitForSection('总览');
  await waitForText('Auto Dream');
  console.log('[verify-memory-ui] Overview and Auto Dream passed');

  await clickText('我的记忆');
  await waitForSection('我的记忆');
  await waitForText('新建记忆');
  console.log('[verify-memory-ui] Managed memory list passed');

  await clickText('Agent 工作室');
  await waitForSection('Agent 工作室');
  await waitFor(
    () =>
      evaluate(
        "document.body.innerText.includes('受保护宪法') || document.body.innerText.includes('还没有 Agent')"
      ),
    'Agent Studio content'
  );
  console.log('[verify-memory-ui] Agent Studio passed');

  await clickText('Skill 进化');
  await waitForSection('Skill 进化');
  await waitForText('创建候选');
  console.log('[verify-memory-ui] Skill Evolution passed');

  await clickText('治理与审计');
  await waitForSection('治理与审计');
  await waitForText('Auto Dream 只生成候选');
  await waitForText('跨设备同步');
  await waitForText('单条记忆授权');
  console.log('[verify-memory-ui] Governance passed');

  const errorText = await evaluate(`(() => {
    const alert = document.querySelector('[role="alert"]');
    return alert?.innerText || '';
  })()`);
  if (errorText) throw new Error(`Memory Center rendered an error: ${errorText}`);

  let screenshotCaptured = false;
  try {
    const screenshot = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
    });
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, Buffer.from(screenshot.data, 'base64'));
    screenshotCaptured = true;
  } catch (error) {
    console.warn(`[verify-memory-ui] Screenshot unavailable: ${error.message}`);
  }

  const summary = await evaluate(`({
    title: document.title,
    activeSection: document.querySelector('[aria-label="记忆中心栏目"] [aria-current="page"]')?.innerText || '',
    bodyPreview: document.body.innerText.slice(0, 500)
  })`);
  socket.terminate();
  console.log(
    JSON.stringify(
      {
        passed: true,
        port,
        screenshotCaptured,
        outputPath: screenshotCaptured ? outputPath : null,
        ...summary,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(`[verify-memory-ui] ${error.stack || error.message}`);
  process.exit(1);
});

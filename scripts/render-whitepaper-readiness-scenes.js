const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const root = path.resolve(__dirname, '..');
const html = path.join(root, 'scripts', 'whitepaper-readiness-scenes.html');
const outDir = path.join(root, 'docs', 'whitepaper-readiness-assets');
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const scenes = [
  'handover',
  'morning',
  'evening',
  'alert',
  'inspection',
  'seats',
  'resources',
  'followup',
  'incident',
  'opensource',
  'scheduled',
  'remote',
];

if (!fs.existsSync(edge)) {
  throw new Error(`Microsoft Edge not found: ${edge}`);
}

fs.mkdirSync(outDir, { recursive: true });
for (const scene of scenes) {
  const target = path.join(outDir, `${scene}.png`);
  const url = `${pathToFileURL(html).href}?scene=${scene}`;
  const result = spawnSync(
    edge,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      '--window-size=1400,820',
      `--screenshot=${target}`,
      url,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0 || !fs.existsSync(target)) {
    throw new Error(`Failed to render ${scene}: ${result.stderr || result.stdout}`);
  }
  process.stdout.write(`${target}\n`);
}

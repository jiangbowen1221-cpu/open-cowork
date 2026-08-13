const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const html = path.join(root, 'deliverables', '阿拉丁智能系统-功能与性能指标说明书.html');
const pdf = path.join(root, 'deliverables', '阿拉丁智能系统-功能与性能指标说明书.pdf');
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: edge });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(html).href, { waitUntil: 'networkidle' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({
    path: pdf,
    landscape: true,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: '<div style="width:100%;font-family:Microsoft YaHei,sans-serif;font-size:8px;color:#667085;text-align:center;"><span>阿拉丁智能系统 · 功能与性能指标说明书　　</span><span class="pageNumber"></span><span> / </span><span class="totalPages"></span></div>',
    margin: { top: '12mm', right: '12mm', bottom: '15mm', left: '12mm' },
  });
  const title = await page.title();
  await browser.close();
  console.log(JSON.stringify({ pdf, title }, null, 2));
})().catch(error => {
  console.error(error);
  process.exit(1);
});

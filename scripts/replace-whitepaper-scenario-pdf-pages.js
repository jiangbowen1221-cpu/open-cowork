const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

const root = path.resolve(__dirname, '..');
const pdfPath = path.join(root, 'docs', '阿拉丁智能系统产品白皮书-图文版.pdf');
const assets = path.join(root, 'docs', 'whitepaper-readiness-page-assets');
const replacements = new Map([
  [19,'morning'],[20,'evening'],[21,'alert'],[23,'seats'],[24,'resources'],
  [25,'followup'],[26,'incident'],[27,'opensource'],[28,'scheduled'],[29,'remote'],
]);

async function main() {
  const source = await PDFDocument.load(fs.readFileSync(pdfPath));
  const output = await PDFDocument.create();
  for (let pageNo = 1; pageNo <= source.getPageCount(); pageNo += 1) {
    const scene = replacements.get(pageNo);
    if (!scene) {
      const [copied] = await output.copyPages(source, [pageNo - 1]);
      output.addPage(copied);
      continue;
    }
    const oldPage = source.getPage(pageNo - 1);
    const { width, height } = oldPage.getSize();
    const image = await output.embedPng(fs.readFileSync(path.join(assets, `${scene}.png`)));
    const page = output.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }
  const bytes = await output.save({ useObjectStreams: false });
  fs.writeFileSync(pdfPath, bytes);
  process.stdout.write(`${pdfPath}\npages=${output.getPageCount()}\nreplaced=${replacements.size}\n`);
}

main().catch((error) => { console.error(error); process.exit(1); });

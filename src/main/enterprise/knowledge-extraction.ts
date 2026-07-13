import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type {
  KnowledgeExtractionHealth,
  KnowledgeExtractionMetrics,
} from '../../shared/enterprise-types';

const requireFromHere = createRequire(import.meta.url);

export const MAX_EXTRACTED_TEXT_BYTES = 2 * 1024 * 1024;

export interface ExtractionAssessment {
  text: string;
  health: KnowledgeExtractionHealth;
  warnings: string[];
  metrics: KnowledgeExtractionMetrics;
}

export interface ExtractionResult extends ExtractionAssessment {
  mimeType: string;
}

interface PdfParseResult {
  text?: string;
}

type PdfParser = (buffer: Buffer) => Promise<PdfParseResult>;

function roundRatio(value: number): number {
  return Number(value.toFixed(6));
}

function truncateUtf8(text: string): { text: string; truncated: boolean; rawBytes: number } {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= MAX_EXTRACTED_TEXT_BYTES) {
    return { text, truncated: false, rawBytes: buffer.length };
  }
  const truncated = buffer
    .subarray(0, MAX_EXTRACTED_TEXT_BYTES)
    .toString('utf8')
    .replace(/\uFFFD$/, '');
  return { text: truncated, truncated: true, rawBytes: buffer.length };
}

export function assessExtractedText(text: string, sourceBytes: number): ExtractionAssessment {
  const bounded = truncateUtf8(text.replace(/\r\n/g, '\n'));
  const characters = Array.from(bounded.text);
  const count = characters.length || 1;
  const controlCount = characters.filter((character) => {
    const code = character.codePointAt(0) || 0;
    return (code < 32 && !['\n', '\r', '\t'].includes(character)) || (code >= 127 && code <= 159);
  }).length;
  const replacementCount = characters.filter((character) => character === '\uFFFD').length;
  const usefulCount = characters.filter((character) =>
    /[\p{L}\p{N}\p{P}\p{S}\s]/u.test(character)
  ).length;
  const controlCharacterRatio = controlCount / count;
  const replacementCharacterRatio = replacementCount / count;
  const usefulCharacterRatio = usefulCount / count;
  const warnings: string[] = [];

  if (bounded.truncated) {
    warnings.push('抽取文本超过 2 MB，已安全截断；原始文件仍完整保留。');
  }
  if (!bounded.text.trim()) {
    warnings.push('未抽取到可检索文本。');
  }
  if (controlCharacterRatio > 0.02) {
    warnings.push('抽取结果包含过多控制字符，疑似二进制乱码。');
  }
  if (replacementCharacterRatio > 0.01) {
    warnings.push('抽取结果包含过多无效编码字符。');
  }
  if (bounded.text.trim() && usefulCharacterRatio < 0.55) {
    warnings.push('抽取结果的有效文字比例过低。');
  }

  const rejected =
    !bounded.text.trim() ||
    controlCharacterRatio > 0.02 ||
    replacementCharacterRatio > 0.01 ||
    usefulCharacterRatio < 0.55;

  return {
    text: rejected ? '' : bounded.text,
    health: rejected ? 'rejected' : 'ready',
    warnings,
    metrics: {
      sourceBytes,
      rawExtractedBytes: bounded.rawBytes,
      extractedBytes: rejected ? 0 : Buffer.byteLength(bounded.text, 'utf8'),
      characterCount: rejected ? 0 : characters.length,
      controlCharacterRatio: roundRatio(controlCharacterRatio),
      replacementCharacterRatio: roundRatio(replacementCharacterRatio),
      usefulCharacterRatio: roundRatio(usefulCharacterRatio),
      truncated: bounded.truncated,
    },
  };
}

function safeJsonParse(content: string): string {
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)));
}

function extractXmlTextTags(xml: string, tagName = 't'): string[] {
  const pattern = new RegExp(
    `<[^>]*:${tagName}[^>]*>([\\s\\S]*?)<\\/[^>]*:${tagName}>|<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`,
    'gi'
  );
  const values: string[] = [];
  for (const match of xml.matchAll(pattern)) {
    const text = decodeXmlText((match[1] ?? match[2] ?? '').replace(/<[^>]+>/g, ''));
    if (text.trim()) values.push(text.trim());
  }
  return values;
}

async function extractXlsxText(buffer: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings = sharedXml ? extractXmlTextTags(sharedXml, 't') : [];
  const sheetNames = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const sections: string[] = [];

  for (const sheetName of sheetNames) {
    const xml = await zip.file(sheetName)?.async('string');
    if (!xml) continue;
    const lines: string[] = [];
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
      const cells: string[] = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cellMatch[1];
        const body = cellMatch[2];
        const ref = attrs.match(/\br="([^"]+)"/)?.[1] || '';
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
        const formula = body.match(/<f[^>]*>([\s\S]*?)<\/f>/i)?.[1];
        const value = body.match(/<v[^>]*>([\s\S]*?)<\/v>/i)?.[1];
        const inline = extractXmlTextTags(body, 't').join(' ');
        let cellText = '';
        if (formula) {
          cellText = `=${decodeXmlText(formula)}`;
          if (value) cellText += ` (cached: ${decodeXmlText(value)})`;
        } else if (type === 's' && value) {
          cellText = sharedStrings[Number(value)] || '';
        } else {
          cellText = inline || (value ? decodeXmlText(value) : '');
        }
        if (cellText.trim()) cells.push(ref ? `${ref}: ${cellText.trim()}` : cellText.trim());
      }
      if (cells.length) lines.push(cells.join(' | '));
    }
    if (lines.length) sections.push(`${path.basename(sheetName, '.xml')}\n${lines.join('\n')}`);
  }
  return sections.join('\n\n');
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const slides: string[] = [];
  for (const slideName of slideNames) {
    const xml = await zip.file(slideName)?.async('string');
    if (!xml) continue;
    const text = extractXmlTextTags(xml, 't').join('\n');
    if (text.trim()) slides.push(`${path.basename(slideName, '.xml')}\n${text}`);
  }
  return slides.join('\n\n');
}

function limitedAsset(
  kind: string,
  filePath: string,
  mimeType: string,
  sourceBytes: number
): ExtractionResult {
  const warning = `${kind} 资产已保存，但当前本地索引未执行 OCR/ASR/视频转写；接入多模态解析后才能语义检索。`;
  const assessment = assessExtractedText(
    `[${kind} asset: ${path.basename(filePath)}. ${warning}]`,
    sourceBytes
  );
  return { ...assessment, health: 'limited', warnings: [warning], mimeType };
}

export async function extractKnowledgeText(filePath: string): Promise<ExtractionResult> {
  const extension = path.extname(filePath).toLowerCase();
  const buffer = fs.readFileSync(filePath);
  const sourceBytes = buffer.length;
  let text = '';
  let mimeType = 'text/plain';

  try {
    if (extension === '.pdf') {
      const pdfParse = requireFromHere('pdf-parse/lib/pdf-parse.js') as PdfParser;
      const parsed = await pdfParse(buffer);
      text = parsed.text || '';
      mimeType = 'application/pdf';
      if (!text.trim()) {
        const limited = limitedAsset('PDF', filePath, mimeType, sourceBytes);
        return {
          ...limited,
          warnings: ['PDF 未包含可提取文字，可能是扫描件；需要 OCR 后才能检索。'],
        };
      }
    } else if (extension === '.docx') {
      const mammoth = await import('mammoth');
      const parsed = await mammoth.extractRawText({ buffer });
      text = parsed.value;
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    } else if (extension === '.xlsx' || extension === '.xlsm') {
      text = await extractXlsxText(buffer);
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    } else if (extension === '.pptx') {
      text = await extractPptxText(buffer);
      mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    } else if (
      ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff'].includes(extension)
    ) {
      return limitedAsset(
        'Image',
        filePath,
        `image/${extension.slice(1).replace('jpg', 'jpeg')}`,
        sourceBytes
      );
    } else if (['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'].includes(extension)) {
      return limitedAsset('Audio', filePath, `audio/${extension.slice(1)}`, sourceBytes);
    } else if (['.mp4', '.mov', '.avi', '.mkv', '.webm'].includes(extension)) {
      return limitedAsset('Video', filePath, `video/${extension.slice(1)}`, sourceBytes);
    } else {
      const raw = buffer.toString('utf8');
      text = extension === '.json' ? safeJsonParse(raw) : raw;
      if (extension === '.json') mimeType = 'application/json';
      if (extension === '.csv') mimeType = 'text/csv';
      if (extension === '.md') mimeType = 'text/markdown';
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const assessment = assessExtractedText('', sourceBytes);
    return {
      ...assessment,
      mimeType: extension === '.pdf' ? 'application/pdf' : mimeType,
      warnings: [`${extension === '.pdf' ? 'PDF' : '文档'}解析失败：${reason}`],
    };
  }

  const assessment = assessExtractedText(text, sourceBytes);
  return { ...assessment, mimeType };
}

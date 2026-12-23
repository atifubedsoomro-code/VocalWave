import JSZip from 'jszip';

export interface ImportedScriptResult {
  text: string;
  formatLabel: string;
  removedCount: number;
  truncated: boolean;
}

const MAX_SCRIPT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_IMPORT_SCRIPT_WORDS = 20000;

function trimTextToMaxWords(raw: string, maxWords: number): { text: string; truncated: boolean } {
  if (maxWords <= 0) return { text: raw, truncated: false };
  const wordRe = /\S+/g;
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = wordRe.exec(raw)) !== null) {
    count += 1;
    if (count > maxWords) {
      return { text: raw.slice(0, match.index).trimEnd(), truncated: true };
    }
  }
  return { text: raw, truncated: false };
}

export const SCRIPT_FILE_ACCEPT =
  '.txt,.md,.markdown,.docx,.doc,.rtf,.html,.htm,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/rtf,text/html';

const METADATA_LINE_RE =
  /^(?:title|subtitle|author|written by|by|date|created|updated|modified|draft|version|subject|keywords|tags|category|document|prepared by|prepared for|client|project|episode title|copyright|all rights reserved|confidential|table of contents|contents|references|bibliography|appendix|notes)\s*[:—-]?\s*.*$/i;

const PAGE_MARKER_RE =
  /^(?:page\s+\d+(?:\s*(?:of|\/)\s*\d+)?|[-–—•·]\s*\d+\s*[-–—•·]|\d{1,4}|\[\d+\]|p\.\s*\d+|©\s*\d{4}.*|www\.\S+|https?:\/\/\S+)$/i;

function isLikelyStandaloneTitleLine(line: string, isFirstLine: boolean, totalLines: number): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^={3,}$|^-{3,}$|^\*{3,}$/.test(trimmed)) return true;
  if (PAGE_MARKER_RE.test(trimmed)) return true;

  // Short metadata lines like "Author: Jane Doe" or "Date: Dec 23"
  if (METADATA_LINE_RE.test(trimmed) && trimmed.length < 90) {
    // Only drop "Notes:" / "Title:" / "Date:" style lines if they don't look like spoken prose
    if (/[:—-]|^(?:table of contents|contents|copyright|all rights reserved|confidential|references|bibliography|appendix)$/i.test(trimmed)) {
      return true;
    }
  }

  // First short line with no ending punctuation when followed by actual script body
  if (isFirstLine && totalLines >= 2) {
    const words = trimmed.split(/\s+/);
    const hasSentenceEnd = /[.!?۔؟]["'”’)]?$/.test(trimmed);
    const looksLikeTitleCaseOrCaps =
      trimmed === trimmed.toUpperCase() ||
      words.filter((w) => /^[A-Z]/.test(w)).length >= Math.max(1, Math.ceil(words.length * 0.6));
    if (!hasSentenceEnd && words.length <= 12 && looksLikeTitleCaseOrCaps) {
      return true;
    }
  }

  // All-caps short section header lines inside scripts (e.g., "INTRODUCTION", "CHAPTER 1")
  if (
    totalLines >= 3 &&
    trimmed.length <= 45 &&
    trimmed.split(/\s+/).length <= 6 &&
    !/[.!?۔؟]$/.test(trimmed) &&
    /^(?:chapter|section|part|scene|act|intro|introduction|outro|conclusion|summary)\b/i.test(trimmed)
  ) {
    return true;
  }

  return false;
}

function cleanLineFormatting(line: string): string {
  return line
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '')
    .replace(/^\s*>\s+/, '')
    .replace(/^\s*[-*•●▪▸►]\s+/, '')
    .replace(/^\s*\d{1,3}[.)]\s+/, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:])/g, '$1$2')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function stripTitlesAndBoilerplate(raw: string): { text: string; removedCount: number } {
  let working = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let removedCount = 0;

  // Strip YAML frontmatter at top of Markdown files
  const frontmatterMatch = working.match(/^---\n[\s\S]*?\n---\n?/);
  if (frontmatterMatch) {
    removedCount += frontmatterMatch[0].trim().split('\n').length;
    working = working.slice(frontmatterMatch[0].length);
  }

  // Convert setext markdown underline headings (Title\n===) to removable heading lines
  working = working.replace(/^(.+)\n[=]{3,}\s*$/gm, () => {
    removedCount += 1;
    return '';
  });
  working = working.replace(/^(.+)\n[-]{3,}\s*$/gm, () => {
    removedCount += 1;
    return '';
  });

  const rawLines = working.split('\n');
  const nonEmptyTotal = rawLines.filter((l) => l.trim().length > 0).length;
  const outputLines: string[] = [];
  let seenContentLine = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLine = rawLines[i].trim();
    if (!rawLine) {
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      continue;
    }

    if (isLikelyStandaloneTitleLine(rawLine, !seenContentLine, nonEmptyTotal)) {
      removedCount += 1;
      continue;
    }

    const cleaned = cleanLineFormatting(rawLine);
    if (!cleaned || cleaned.length < 2) {
      removedCount += 1;
      continue;
    }

    seenContentLine = true;
    outputLines.push(cleaned);
  }

  const finalText = outputLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: finalText, removedCount };
}

function extractTextFromHtmlString(html: string): { text: string; removedCount: number } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  let removedCount = 0;

  // Drop non-spoken structural & heading elements
  const dropSelectors = [
    'script',
    'style',
    'noscript',
    'head',
    'header',
    'footer',
    'nav',
    'aside',
    'title',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'figure figcaption',
    'sup',
  ];
  for (const sel of dropSelectors) {
    const nodes = doc.querySelectorAll(sel);
    nodes.forEach((node) => {
      if (sel.startsWith('h') && node.textContent?.trim()) {
        removedCount += 1;
      }
      node.remove();
    });
  }

  const blocks = doc.body?.querySelectorAll('p, li, blockquote, div');
  const lines: string[] = [];
  if (blocks && blocks.length > 0) {
    blocks.forEach((el) => {
      // Skip wrapper divs that contain block children so text isn't duplicated
      if (
        el.tagName === 'DIV' &&
        el.querySelector('p, li, blockquote, div')
      ) {
        return;
      }
      const txt = el.textContent?.replace(/\s+/g, ' ').trim() || '';
      if (txt) lines.push(txt);
    });
  }

  const rawJoined = lines.length > 0 ? lines.join('\n\n') : doc.body?.textContent || '';
  const stripped = stripTitlesAndBoilerplate(rawJoined);
  return {
    text: stripped.text,
    removedCount: removedCount + stripped.removedCount,
  };
}

function extractTextFromRtf(rtf: string): string {
  // Remove fonttbl / colortbl / stylesheet / info groups
  let s = rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|header|footer|footnote|comment)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, ' ')
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, ' ')
    .replace(/\\'[0-9a-f]{2}/gi, (match) => {
      const code = parseInt(match.slice(2), 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\\u(-?\d+)\??/g, (_, numStr) => {
      const code = Number(numStr);
      const normalized = code < 0 ? code + 65536 : code;
      return String.fromCharCode(normalized);
    })
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '');
  return s;
}

const DOCX_SKIP_STYLES_RE =
  /^(?:title|subtitle|heading\s*\d*|header|footer|toc\s*\d*|table\s*of\s*contents|caption|footnote|endnote|comment|bibliography|normalwebheading)/i;

async function extractTextFromDocx(file: File): Promise<{ text: string; removedCount: number }> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('This Word document does not contain readable body text.');
  }

  const xmlText = await docXmlFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));

  const keptLines: string[] = [];
  let removedCount = 0;

  for (const p of paragraphs) {
    const styleEl = p.getElementsByTagName('w:pStyle')[0];
    const styleVal =
      styleEl?.getAttribute('w:val') || styleEl?.getAttribute('val') || '';
    if (styleVal && DOCX_SKIP_STYLES_RE.test(styleVal.trim())) {
      removedCount += 1;
      continue;
    }

    const parts: string[] = [];
    const nodes = Array.from(p.getElementsByTagName('*'));
    for (const node of nodes) {
      if (node.tagName === 'w:t' && node.textContent) {
        parts.push(node.textContent);
      } else if (node.tagName === 'w:br') {
        parts.push('\n');
      } else if (node.tagName === 'w:tab') {
        parts.push(' ');
      }
    }

    const line = parts.join('').replace(/[ \t]{2,}/g, ' ').trim();
    if (!line) continue;
    keptLines.push(line);
  }

  const stripped = stripTitlesAndBoilerplate(keptLines.join('\n\n'));
  return {
    text: stripped.text,
    removedCount: removedCount + stripped.removedCount,
  };
}

async function extractTextFromPdf(file: File): Promise<{ text: string; removedCount: number }> {
  const pdfjs = await import('pdfjs-dist');
  const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;

  interface PdfLine {
    text: string;
    height: number;
    page: number;
  }

  const allLines: PdfLine[] = [];
  const lineFreq = new Map<string, Set<number>>();

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    // Group items by approximate baseline Y coordinate
    const buckets = new Map<number, { items: { str: string; x: number; height: number }[] }>();

    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const str = rawItem.str;
      const transform = rawItem.transform as number[];
      const x = transform?.[4] ?? 0;
      const y = Math.round((transform?.[5] ?? 0) / 3) * 3;
      const height = Math.abs(rawItem.height || transform?.[3] || 10);
      if (!buckets.has(y)) buckets.set(y, { items: [] });
      buckets.get(y)!.items.push({ str, x, height });
    }

    const sortedYs = Array.from(buckets.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const items = buckets.get(y)!.items.sort((a, b) => a.x - b.x);
      const text = items
        .map((it) => it.str)
        .join(' ')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
      if (!text) continue;
      const avgHeight =
        items.reduce((acc, it) => acc + it.height, 0) / Math.max(1, items.length);
      allLines.push({ text, height: avgHeight, page: pageNum });

      const key = text.toLowerCase();
      if (!lineFreq.has(key)) lineFreq.set(key, new Set());
      lineFreq.get(key)!.add(pageNum);
    }
  }

  if (allLines.length === 0) {
    throw new Error('No readable text found in this PDF. Scanned image PDFs are not supported.');
  }

  // Estimate normal body font height via median
  const heights = allLines.map((l) => l.height).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 10;

  let removedCount = 0;
  const bodyLines: string[] = [];

  for (const line of allLines) {
    const freqPages = lineFreq.get(line.text.toLowerCase())?.size || 0;
    const isRepeatedHeaderFooter = pdf.numPages >= 2 && freqPages >= Math.min(2, pdf.numPages);
    const isOversizedTitle = line.height >= medianHeight * 1.24;
    const isPageNumber = PAGE_MARKER_RE.test(line.text);

    if (isRepeatedHeaderFooter || isOversizedTitle || isPageNumber) {
      removedCount += 1;
      continue;
    }

    bodyLines.push(line.text);
  }

  const stripped = stripTitlesAndBoilerplate(bodyLines.join('\n'));
  return {
    text: stripped.text,
    removedCount: removedCount + stripped.removedCount,
  };
}

function tryDecodeLegacyDocText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const textDecoder = new TextDecoder('utf-8', { fatal: false });
  const head = textDecoder.decode(bytes.slice(0, 512));

  // Many Google Docs / Word ".doc" exports are actually HTML or RTF
  if (/<html|<body|<!doctype/i.test(head)) {
    return extractTextFromHtmlString(textDecoder.decode(bytes)).text;
  }
  if (/^\s*\{\\rtf/i.test(head)) {
    return extractTextFromRtf(textDecoder.decode(bytes));
  }

  // Check if it's actually a zipped DOCX saved with a .doc extension
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return '__DOCX_MISNAMED__';
  }

  throw new Error(
    'Older binary .doc files cannot be read directly in the browser. Please re-save it as .docx, .pdf, or .txt.'
  );
}

export async function importScriptFromFile(
  file: File,
  options: { maxChars?: number; maxWords?: number } = {}
): Promise<ImportedScriptResult> {
  if (file.size > MAX_SCRIPT_FILE_BYTES) {
    throw new Error('File must be 20 MB or smaller.');
  }

  const maxChars = options.maxChars ?? 0;
  const maxWords = options.maxWords ?? MAX_IMPORT_SCRIPT_WORDS;
  const lowerName = file.name.toLowerCase();
  let result: { text: string; removedCount: number };
  let formatLabel = 'text';

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    formatLabel = 'PDF';
    result = await extractTextFromPdf(file);
  } else if (
    lowerName.endsWith('.docx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    formatLabel = 'Word / Docs';
    result = await extractTextFromDocx(file);
  } else if (lowerName.endsWith('.doc') || file.type === 'application/msword') {
    formatLabel = 'Word';
    const buf = await file.arrayBuffer();
    const decoded = tryDecodeLegacyDocText(buf);
    if (decoded === '__DOCX_MISNAMED__') {
      result = await extractTextFromDocx(file);
    } else {
      result = stripTitlesAndBoilerplate(decoded);
    }
  } else if (lowerName.endsWith('.rtf') || file.type === 'application/rtf') {
    formatLabel = 'RTF';
    const raw = await file.text();
    result = stripTitlesAndBoilerplate(extractTextFromRtf(raw));
  } else if (
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    file.type === 'text/html'
  ) {
    formatLabel = 'HTML';
    const raw = await file.text();
    result = extractTextFromHtmlString(raw);
  } else if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) {
    formatLabel = 'Markdown';
    const raw = await file.text();
    result = stripTitlesAndBoilerplate(raw);
  } else {
    formatLabel = 'Plain text';
    const raw = await file.text();
    result = stripTitlesAndBoilerplate(raw);
  }

  if (!result.text) {
    throw new Error('Could not find spoken script text in that file after removing headings and metadata.');
  }

  let text = result.text;
  let truncated = false;
  if (maxWords > 0) {
    const trimmedWords = trimTextToMaxWords(text, maxWords);
    text = trimmedWords.text;
    if (trimmedWords.truncated) truncated = true;
  }
  if (maxChars > 0 && text.length > maxChars) {
    text = text.slice(0, maxChars).trimEnd();
    truncated = true;
  }

  return {
    text,
    formatLabel,
    removedCount: result.removedCount,
    truncated,
  };
}

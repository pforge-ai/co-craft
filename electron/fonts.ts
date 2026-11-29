import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { BUILT_IN_FONTS, mergeFontCatalog } from '../src/core/fonts';
import type { FontCategory, FontEntry } from '../src/core/types';

const execFileAsync = promisify(execFile);

export const ALLOWED_FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.woff2', '.woff']);
export const MAX_CUSTOM_FONT_BYTES = 35 * 1024 * 1024; // 35 MB

const FC_LIST_CANDIDATES = ['fc-list', '/opt/homebrew/bin/fc-list', '/usr/local/bin/fc-list'];

const SYSTEM_FONT_DIRS = [
  '/System/Library/Fonts',
  '/System/Library/Fonts/Supplemental',
  '/Library/Fonts',
  join(homedir(), 'Library', 'Fonts'),
];

/** Curated priority order for common macOS CJK & cinema editorial system fonts. */
const PRIORITY_SYSTEM_FAMILIES: readonly string[] = [
  'PingFang SC',
  'Hiragino Sans GB',
  'Songti SC',
  'Kaiti SC',
  'Heiti SC',
  'STFangsong',
  'Yuanti SC',
  'STSong',
  'STKaiti',
  'STHeiti',
  'Lantinghei SC',
  'Xingkai SC',
  'Baoli SC',
  'Libian SC',
  'Wawati SC',
  'Weibei SC',
  'Hannotate SC',
  'HanziPen SC',
  'PingFang TC',
  'PingFang HK',
  'Songti TC',
  'Kaiti TC',
  'Helvetica Neue',
  'Avenir Next',
  'Futura',
  'Georgia',
  'Baskerville',
  'Didot',
  'Palatino',
  'Menlo',
  'Monaco',
];

const PRIORITY_SYSTEM_RANK = new Map(PRIORITY_SYSTEM_FAMILIES.map((f, i) => [f.toLowerCase(), i]));

/** Friendly Chinese labels for well-known macOS CJK system fonts when fc-list returns only English names. */
const KNOWN_SYSTEM_LABELS: Record<string, string> = {
  'pingfang sc': '苹方-简 · PingFang SC',
  'hiragino sans gb': '冬青黑体 · Hiragino Sans GB',
  'songti sc': '宋体-简 · Songti SC',
  'kaiti sc': '楷体-简 · Kaiti SC',
  'heiti sc': '黑体-简 · Heiti SC',
  stfangsong: '华文仿宋 · STFangsong',
  'yuanti sc': '圆体-简 · Yuanti SC',
  stsong: '华文宋体 · STSong',
  stkaiti: '华文楷体 · STKaiti',
  stheiti: '华文黑体 · STHeiti',
  'lantinghei sc': '兰亭黑-简 · Lantinghei SC',
  'xingkai sc': '行楷-简 · Xingkai SC',
  'baoli sc': '报隶-简 · Baoli SC',
  'libian sc': '隶变-简 · Libian SC',
  'wawati sc': '娃娃体-简 · Wawati SC',
  'weibei sc': '魏碑-简 · Weibei SC',
  'hannotate sc': '手札体-简 · Hannotate SC',
  'hanzipen sc': '翩翩体-简 · HanziPen SC',
  'pingfang tc': '苹方-繁 · PingFang TC',
  'pingfang hk': '苹方-港 · PingFang HK',
};

/** Well-known macOS system font filenames mapped to canonical CSS family names (for fallback dir scan). */
const MAC_FILENAME_TO_FAMILY: Record<string, string> = {
  pingfang: 'PingFang SC',
  songti: 'Songti SC',
  kaiti: 'Kaiti SC',
  'stheitilight': 'Heiti SC',
  'stheitimedium': 'Heiti SC',
  stfangsong: 'STFangsong',
  yuanti: 'Yuanti SC',
  'hiragino sans gb': 'Hiragino Sans GB',
  helveticaneue: 'Helvetica Neue',
  avenir: 'Avenir',
  'avenir next': 'Avenir Next',
  menlo: 'Menlo',
  monaco: 'Monaco',
  futura: 'Futura',
  georgia: 'Georgia',
  baskerville: 'Baskerville',
  didot: 'Didot',
  palatino: 'Palatino',
};

const EXCLUDED_SYMBOL_PATTERN =
  /^(apple color emoji|apple symbols|apple braille|symbol|zapf dingbats|wingdings|webdings|lastresort|gb18030 bitmap|bodoni ornaments|hoefler text ornaments|stix|noto sans symbols|noto sans math|kefa|khmer|lao|myanmar|sinhala|tamil|telugu|kannada|malayalam|bengali|gujarati|gurmukhi|oriya|devanagari|tibetan|geez|ethiopic|armenian|georgian|hebrew|arabic|syriac|thaana|nko|cherokee|canadian|deseret|shavian|osage|vai|adlam|braille|emoji)/i;

let systemFontsCache: FontEntry[] | null = null;

function hasCjkChars(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(text);
}

function slugifyFontId(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 2) return ascii.slice(0, 48);
  return createHash('sha1').update(input).digest('hex').slice(0, 12);
}

export function classifyFontCategory(nameOrFamily: string): FontCategory {
  const s = nameOrFamily.trim();
  if (
    /\b(mono|code|consolas|courier|menlo|monaco|fira\s*code|jetbrains|hack|inconsolata|iosevka|pt\s*mono|sf\s*mono|andale\s*mono|source\s*code|ibm\s*plex\s*mono|ocr|terminal)\b/i.test(
      s,
    ) ||
    /等宽/.test(s)
  ) {
    return 'mono';
  }
  if (
    /(kaiti|\bkai\b|wenkai|楷|行楷|手写|草书|毛笔|手札|翩翩|娃娃|brush|script|hand|cursive|caveat|pacifico|snell|zapfino|bradley|marker|chalk|noteworthy|shan\s*zheng|xingkai|hannotate|hanzipen|wawati|lingwai|yuppy)/i.test(
      s,
    )
  ) {
    return 'handwriting';
  }
  if (
    /(songti|fangsong|\bsong\b|仿宋|宋体|明朝|mincho|ming|serif|georgia|times|garamond|baskerville|palatino|didot|bodoni|caslon|hoefler|cochin|playfair|merriweather|lora|cambria|charter|iowan|athelas|superclarendon|zhuque|xiaowei|new\s*york)/i.test(
      s,
    )
  ) {
    return 'serif';
  }
  if (
    /(display|poster|headline|impact|bebas|smiley|得意黑|kuaile|快乐|黄油|copperplate|papyrus|phosphate|signpainter|trattatello|luminari|herculanum|stencil|grotesk|oswald|anton|righteous|bungee|baoli|libian|weibei|lisu|报隶|隶变|魏碑|综艺)/i.test(
      s,
    )
  ) {
    return 'display';
  }
  return 'sans';
}

function defaultPreviewSample(family: string, category: FontCategory): string {
  const isCjk =
    hasCjkChars(family) ||
    /(sc|tc|hk|gb|cjk|pingfang|songti|kaiti|heiti|yuanti|fangsong|hiragino|lanting|xingkai|baoli|libian|wawati|weibei|hannotate|hanzipen|smiley|wenkai|zhuque|zcool|xihei|noto.*sc|source\s*han|alibaba|harmony|misans)/i.test(
      family,
    );
  if (category === 'mono') return '00:01:24:08 · MONO';
  if (isCjk) {
    if (category === 'serif') return '电影序幕 · 典雅衬线';
    if (category === 'handwriting') return '手写笔韵 · 温润叙事';
    if (category === 'display') return '视觉焦点 · 醒目标题';
    return '清晰现代 · 字幕正文';
  }
  if (category === 'serif') return 'Editorial Cinema Title';
  if (category === 'handwriting') return 'Handwritten Story Note';
  if (category === 'display') return 'HEADLINE · TRAILER';
  return 'Clean Modern Typography';
}

function isFilteredSystemFamily(family: string): boolean {
  const trimmed = family.trim();
  if (!trimmed || trimmed.startsWith('.') || trimmed.startsWith('_')) return true;
  if (EXCLUDED_SYMBOL_PATTERN.test(trimmed)) return true;
  if (/(symbols|ornaments|dingbats|emoji|braille|math|bitmap|lastresort)$/i.test(trimmed)) return true;
  return false;
}

function makeSystemFontEntry(family: string, localizedAlias?: string): FontEntry {
  const cleanFamily = family.replace(/["'\\;{}<>]/g, '').trim();
  const knownLabel = KNOWN_SYSTEM_LABELS[cleanFamily.toLowerCase()];
  const displayName =
    knownLabel ||
    (localizedAlias && localizedAlias !== cleanFamily && hasCjkChars(localizedAlias)
      ? `${localizedAlias} · ${cleanFamily}`
      : cleanFamily);
  const category = classifyFontCategory(`${displayName} ${cleanFamily}`);
  return {
    id: `sys-${slugifyFontId(cleanFamily)}`,
    name: displayName,
    family: cleanFamily,
    source: 'system',
    category,
    previewSample: defaultPreviewSample(displayName, category),
    scope: 'system',
  };
}

function sortSystemFonts(entries: FontEntry[]): FontEntry[] {
  return entries.sort((a, b) => {
    const rankA = PRIORITY_SYSTEM_RANK.get(a.family.toLowerCase());
    const rankB = PRIORITY_SYSTEM_RANK.get(b.family.toLowerCase());
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;

    const cjkA = hasCjkChars(a.name) ? 0 : 1;
    const cjkB = hasCjkChars(b.name) ? 0 : 1;
    if (cjkA !== cjkB) return cjkA - cjkB;

    return a.family.localeCompare(b.family, 'en');
  });
}

async function scanSystemFontsViaFcList(): Promise<FontEntry[] | null> {
  let stdout = '';
  let ran = false;
  for (const bin of FC_LIST_CANDIDATES) {
    try {
      const res = await execFileAsync(bin, [':', 'family'], {
        timeout: 4500,
        maxBuffer: 4 * 1024 * 1024,
      });
      stdout = res.stdout;
      ran = true;
      break;
    } catch {
      // Try next candidate path
    }
  }
  if (!ran || !stdout.trim()) return null;

  const byFamily = new Map<string, FontEntry>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const aliases = line
      .split(/(?<!\\),/)
      .map((s) => s.replace(/\\(.)/g, '$1').trim())
      .filter(Boolean);
    if (!aliases.length) continue;

    // Prefer ASCII/Latin name as CSS family for best Chromium/CoreText compatibility,
    // while keeping any CJK alias as a friendly display label.
    const primary = aliases.find((a) => !hasCjkChars(a)) || aliases[0];
    const cjkAlias = aliases.find((a) => hasCjkChars(a));
    if (isFilteredSystemFamily(primary)) continue;

    const key = primary.toLowerCase();
    if (!byFamily.has(key)) {
      byFamily.set(key, makeSystemFontEntry(primary, cjkAlias));
    }
  }
  // On macOS 13+, PingFang SC lives in CoreText AssetsV2 outside fontconfig's default paths.
  if (process.platform === 'darwin' && !byFamily.has('pingfang sc')) {
    byFamily.set('pingfang sc', makeSystemFontEntry('PingFang SC'));
  }
  return sortSystemFonts(Array.from(byFamily.values()));
}

function deriveFamilyFromSystemFilename(filename: string): string {
  const stem = basename(filename, extname(filename)).trim();
  const mapped = MAC_FILENAME_TO_FAMILY[stem.toLowerCase()];
  if (mapped) return mapped;
  return stem
    .replace(/[-_](Regular|Bold|Italic|Oblique|Medium|Light|Thin|Semibold|SemiBold|Black|Heavy|ExtraBold|ExtraLight|Variable|VF|W\d+)$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function scanSystemFontsViaDirectories(): Promise<FontEntry[]> {
  const byFamily = new Map<string, FontEntry>();
  const allowedSystemExts = new Set(['.ttf', '.otf', '.ttc', '.dfont']);

  for (const dir of SYSTEM_FONT_DIRS) {
    if (!existsSync(dir)) continue;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of items) {
      if (!item.isFile()) continue;
      if (item.name.startsWith('.')) continue;
      const ext = extname(item.name).toLowerCase();
      if (!allowedSystemExts.has(ext)) continue;
      const family = deriveFamilyFromSystemFilename(item.name);
      if (isFilteredSystemFamily(family)) continue;
      const key = family.toLowerCase();
      if (!byFamily.has(key)) {
        byFamily.set(key, makeSystemFontEntry(family));
      }
    }
  }
  return sortSystemFonts(Array.from(byFamily.values()));
}

/**
 * Safely scans installed macOS system fonts with in-memory caching.
 * Prefers `fc-list : family` and falls back to macOS system font directories.
 */
export async function listSystemFonts(forceRefresh = false): Promise<FontEntry[]> {
  if (systemFontsCache && !forceRefresh) {
    return systemFontsCache.map((f) => ({ ...f }));
  }
  const viaFc = await scanSystemFontsViaFcList();
  const list = viaFc && viaFc.length > 0 ? viaFc : await scanSystemFontsViaDirectories();
  systemFontsCache = list;
  return list.map((f) => ({ ...f }));
}

function deriveCustomFontNames(fileName: string): { name: string; family: string } {
  const stem = basename(fileName, extname(fileName));
  const cleaned = stem
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/["'\\;{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'Custom Font';
  const family = base
    .replace(/\s+(Regular|Normal|Variable|VF)$/i, '')
    .trim() || base;
  return { name: base, family };
}

function makeCustomFontEntry(fileName: string, filePath: string, scope: 'user' | 'project'): FontEntry {
  const { name, family } = deriveCustomFontNames(fileName);
  const category = classifyFontCategory(`${name} ${family}`);
  return {
    id: `custom-${scope}-${slugifyFontId(fileName)}`,
    name,
    family,
    source: 'custom',
    category,
    urlPath: `fonts/${scope}/${fileName}`,
    filePath,
    previewSample: defaultPreviewSample(name, category),
    scope,
  };
}

async function scanCustomFontDir(dir: string, scope: 'user' | 'project'): Promise<FontEntry[]> {
  if (!dir || !existsSync(dir)) return [];
  let items;
  try {
    items = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const results: FontEntry[] = [];
  for (const item of items) {
    if (!item.isFile() || item.name.startsWith('.')) continue;
    const ext = extname(item.name).toLowerCase();
    if (!ALLOWED_FONT_EXTENSIONS.has(ext)) continue;
    const fullPath = join(dir, item.name);
    try {
      const info = await stat(fullPath);
      if (!info.isFile() || info.size <= 0 || info.size > MAX_CUSTOM_FONT_BYTES) continue;
    } catch {
      continue;
    }
    results.push(makeCustomFontEntry(item.name, fullPath, scope));
  }
  return results.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

/**
 * Scans project-local (`<projectPath>/assets/fonts`) and user-library (`userFontsDir`) custom fonts.
 */
export async function listCustomFonts(userFontsDir: string, projectPath?: string): Promise<FontEntry[]> {
  const projectFontsDir = projectPath ? join(projectPath, 'assets', 'fonts') : '';
  const [projectFonts, userFonts] = await Promise.all([
    projectFontsDir ? scanCustomFontDir(projectFontsDir, 'project') : Promise.resolve([]),
    userFontsDir ? scanCustomFontDir(userFontsDir, 'user') : Promise.resolve([]),
  ]);
  return mergeFontCatalog(projectFonts, userFonts);
}

function isValidFontHeader(header: Buffer, ext: string): boolean {
  if (header.length < 4) return false;
  const tag = header.subarray(0, 4).toString('ascii');
  if (ext === '.woff2') return tag === 'wOF2';
  if (ext === '.woff') return tag === 'wOFF';
  // TrueType / OpenType / Apple TrueType / PostScript CFF
  if (tag === 'OTTO' || tag === 'true' || tag === 'typ1' || tag === 'ttcf') return true;
  return header[0] === 0x00 && header[1] === 0x01 && header[2] === 0x00 && header[3] === 0x00;
}

function sanitizeFontFileName(rawName: string): string {
  const ext = extname(rawName).toLowerCase();
  const stem = basename(rawName, extname(rawName))
    .replace(/[/\\:*?"<>|;{}]/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${stem || 'font'}${ext}`;
}

/**
 * Validates and imports a local `.ttf/.otf/.woff2/.woff` font file into `destDir` (user or project library).
 */
export async function importFontFile(
  srcFile: string,
  destDir: string,
  scope: 'user' | 'project',
): Promise<FontEntry> {
  const resolvedSrc = resolve(srcFile);
  const ext = extname(resolvedSrc).toLowerCase();
  if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
    throw new Error('仅支持导入 .ttf、.otf、.woff2、.woff 字体文件');
  }

  let info;
  try {
    info = await stat(resolvedSrc);
  } catch {
    throw new Error('字体源文件不存在或无法读取');
  }
  if (!info.isFile() || info.size <= 0) {
    throw new Error('字体文件无效或为空');
  }
  if (info.size > MAX_CUSTOM_FONT_BYTES) {
    throw new Error(`字体文件超过 35MB 限制（当前 ${(info.size / (1024 * 1024)).toFixed(1)}MB）`);
  }

  // Verify font magic bytes so HTML pages or corrupt binaries cannot be imported.
  const handle = await open(resolvedSrc, 'r');
  try {
    const header = Buffer.alloc(4);
    const { bytesRead } = await handle.read(header, 0, 4, 0);
    if (bytesRead < 4 || !isValidFontHeader(header, ext)) {
      throw new Error('文件头校验失败，不是有效的 TTF/OTF/WOFF/WOFF2 字体文件');
    }
  } finally {
    await handle.close();
  }

  const resolvedDestDir = resolve(destDir);
  await mkdir(resolvedDestDir, { recursive: true });

  const baseSafeName = sanitizeFontFileName(basename(resolvedSrc));
  let targetName = baseSafeName;
  let targetPath = resolve(resolvedDestDir, targetName);

  // Deduplicate if exact same file already exists; otherwise suffix to avoid clobbering a distinct font.
  if (existsSync(targetPath)) {
    const [srcBuf, dstBuf] = await Promise.all([readFile(resolvedSrc), readFile(targetPath)]);
    const sameContent =
      srcBuf.length === dstBuf.length &&
      createHash('sha256').update(srcBuf).digest('hex') === createHash('sha256').update(dstBuf).digest('hex');
    if (!sameContent) {
      const shortHash = createHash('sha1').update(srcBuf).digest('hex').slice(0, 6);
      const stem = basename(baseSafeName, ext);
      targetName = `${stem}-${shortHash}${ext}`;
      targetPath = resolve(resolvedDestDir, targetName);
    }
  }

  if (!targetPath.startsWith(resolvedDestDir + '/')) {
    throw new Error('非法的目标字体路径');
  }

  if (resolvedSrc !== targetPath) {
    await copyFile(resolvedSrc, targetPath);
  }

  return makeCustomFontEntry(targetName, targetPath, scope);
}

/**
 * Lists all available fonts across three layers:
 * 1) Bundled SIL OFL 1.1 studio fonts present in `<resources>/public/fonts`
 * 2) Custom imported fonts (project-local + user library)
 * 3) Legacy fallback presets + auto-discovered macOS system fonts
 */
export async function listAllFonts(opts: {
  resources: string;
  userFontsDir: string;
  projectPath?: string;
}): Promise<FontEntry[]> {
  const builtinDir = join(opts.resources, 'public', 'fonts');
  const bundledBuiltins: FontEntry[] = [];
  const legacyFallbacks: FontEntry[] = [];

  for (const entry of BUILT_IN_FONTS) {
    if (entry.source === 'builtin' && entry.urlPath) {
      const fileName = basename(entry.urlPath);
      const diskPath = join(builtinDir, fileName);
      if (existsSync(diskPath)) {
        bundledBuiltins.push({ ...entry, filePath: diskPath });
      }
    } else if (entry.source === 'system') {
      legacyFallbacks.push({ ...entry });
    }
  }

  const [customFonts, systemFonts] = await Promise.all([
    listCustomFonts(opts.userFontsDir, opts.projectPath),
    listSystemFonts(),
  ]);

  return mergeFontCatalog(bundledBuiltins, customFonts, [...legacyFallbacks, ...systemFonts]);
}

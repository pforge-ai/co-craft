import type { FontCategory, FontEntry } from './types';

export const BUILT_IN_FONTS: FontEntry[] = [
  // ── Bundled SIL OFL 1.1 CJK / Bilingual Studio Fonts ──
  {
    id: 'builtin-smiley-sans',
    name: '得意黑 · Smiley Sans',
    family: 'Smiley Sans',
    source: 'builtin',
    category: 'display',
    urlPath: 'fonts/builtin/SmileySans-Oblique.woff2',
    weights: [400],
    previewSample: '锋芒标题 · 视觉冲击',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-lxgw-wenkai',
    name: '霞鹜文楷 · LXGW WenKai',
    family: 'LXGW WenKai Lite',
    source: 'builtin',
    category: 'handwriting',
    urlPath: 'fonts/builtin/LXGWWenKaiLite-Regular.woff2',
    weights: [400],
    previewSample: '温润书卷 · 故事旁白',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-lxgw-neoxihei',
    name: '霞鹜新晰黑 · Neo XiHei',
    family: 'LXGW Neo XiHei',
    source: 'builtin',
    category: 'sans',
    urlPath: 'fonts/builtin/LXGWNeoXiHei-Regular.woff2',
    weights: [400],
    previewSample: '现代清晰 · 字幕正文',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-zhuque-fangsong',
    name: '朱雀仿宋 · Zhuque Fangsong',
    family: 'Zhuque Fangsong',
    source: 'builtin',
    category: 'serif',
    urlPath: 'fonts/builtin/ZhuqueFangsong-Regular.woff2',
    weights: [400],
    previewSample: '电影序幕 · 典雅仿宋',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-zcool-kuaile',
    name: '站酷快乐体 · ZCOOL KuaiLe',
    family: 'ZCOOL KuaiLe',
    source: 'builtin',
    category: 'display',
    urlPath: 'fonts/builtin/ZCOOLKuaiLe-Regular.woff2',
    weights: [400],
    previewSample: '轻快圆润 · 综艺花字',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-ma-shan-zheng',
    name: '马善政毛笔楷书 · Ma Shan Zheng',
    family: 'Ma Shan Zheng',
    source: 'builtin',
    category: 'handwriting',
    urlPath: 'fonts/builtin/MaShanZheng-Regular.woff2',
    weights: [400],
    previewSample: '国风意境 · 水墨片头',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },

  // ── Bundled SIL OFL 1.1 Cinema / Display / Editorial / Code Fonts ──
  {
    id: 'builtin-inter',
    name: 'Inter · 现代无衬线',
    family: 'Inter',
    source: 'builtin',
    category: 'sans',
    urlPath: 'fonts/builtin/Inter-Variable.woff2',
    weights: [300, 400, 500, 600, 700, 800],
    previewSample: 'Clean Modern UI & Titles',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-space-grotesk',
    name: 'Space Grotesk · 科技标题',
    family: 'Space Grotesk',
    source: 'builtin',
    category: 'display',
    urlPath: 'fonts/builtin/SpaceGrotesk-Variable.woff2',
    weights: [400, 500, 600, 700],
    previewSample: 'TECH LAUNCH · 2026',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-playfair-display',
    name: 'Playfair Display · 杂志衬线',
    family: 'Playfair Display',
    source: 'builtin',
    category: 'serif',
    urlPath: 'fonts/builtin/PlayfairDisplay-Variable.woff2',
    weights: [400, 500, 600, 700, 800],
    previewSample: 'Editorial Cinema Title',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-bebas-neue',
    name: 'Bebas Neue · 电影海报',
    family: 'Bebas Neue',
    source: 'builtin',
    category: 'display',
    urlPath: 'fonts/builtin/BebasNeue-Regular.woff2',
    weights: [400],
    previewSample: 'CHAPTER ONE · TRAILER',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-jetbrains-mono',
    name: 'JetBrains Mono · 等宽代码',
    family: 'JetBrains Mono',
    source: 'builtin',
    category: 'mono',
    urlPath: 'fonts/builtin/JetBrainsMono-Variable.woff2',
    weights: [400, 500, 600, 700],
    previewSample: '00:01:24:08 · 30 FPS',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },
  {
    id: 'builtin-caveat',
    name: 'Caveat · 英文手写',
    family: 'Caveat',
    source: 'builtin',
    category: 'handwriting',
    urlPath: 'fonts/builtin/Caveat-Variable.woff2',
    weights: [400, 500, 600, 700],
    previewSample: 'Handwritten Vlog Note',
    license: 'SIL OFL 1.1',
    scope: 'builtin',
  },

  // ── Legacy System Fallback Keys (preserves backward compatibility for v0.1-v0.5 projects) ──
  {
    id: 'builtin-sans',
    name: '系统无衬线 · 苹方',
    family: 'sans',
    source: 'system',
    category: 'sans',
    previewSample: '清晰现代 · Modern Sans',
    scope: 'system',
  },
  {
    id: 'builtin-serif',
    name: '人文衬线 · 宋体',
    family: 'serif',
    source: 'system',
    category: 'serif',
    previewSample: '温润叙事 · Editorial Serif',
    scope: 'system',
  },
  {
    id: 'builtin-rounded',
    name: '柔和圆体',
    family: 'rounded',
    source: 'system',
    category: 'sans',
    previewSample: '轻快亲和 · Soft Rounded',
    scope: 'system',
  },
  {
    id: 'builtin-mono',
    name: '等宽代码 · SF Mono',
    family: 'mono',
    source: 'system',
    category: 'mono',
    previewSample: '01:24:08 · MONO',
    scope: 'system',
  },
];

export const FONT_CATEGORY_LABELS: Record<FontCategory | 'all', string> = {
  all: '全部',
  sans: '无衬线',
  serif: '衬线体',
  display: '标题/展示',
  handwriting: '手写/文艺',
  mono: '等宽/科技',
};

const LEGACY_STACKS: Record<string, string> = {
  sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif',
  serif: '"Songti SC", "Noto Serif SC", Georgia, serif',
  mono: '"SF Mono", Menlo, Monaco, Consolas, monospace',
  rounded: '"PingFang SC", "Hiragino Maru Gothic ProN", "SF Pro Rounded", sans-serif',
};

const BUILTIN_CATEGORY_BY_FAMILY = new Map<string, FontCategory>(
  BUILT_IN_FONTS.map((f) => [f.family.toLowerCase(), f.category]),
);

/**
 * Resolves a Clip `fontFamily` value (legacy key like 'sans' OR a bundled/custom/system CSS family name)
 * into a safe CSS font-family stack with graceful CJK fallback.
 */
export function resolveFontFamilyCss(familyKey: unknown): string {
  const raw = String(familyKey || 'sans').trim();
  if (!raw) return LEGACY_STACKS.sans;
  if (LEGACY_STACKS[raw]) return LEGACY_STACKS[raw];
  const safe = raw.replace(/["'\\;{}<>]/g, '').trim();
  if (!safe) return LEGACY_STACKS.sans;
  const knownCategory = BUILTIN_CATEGORY_BY_FAMILY.get(safe.toLowerCase());
  if (knownCategory === 'mono' || /\b(mono|code|consolas|courier|menlo|monaco)\b/i.test(safe)) {
    return `"${safe}", "SF Mono", Menlo, "PingFang SC", monospace`;
  }
  if (knownCategory === 'serif' || /(serif|song|fangsong|ming|mincho|georgia|garamond|playfair|didot)/i.test(safe)) {
    return `"${safe}", "Songti SC", Georgia, serif`;
  }
  return `"${safe}", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
}

export function fontFormatFromPath(urlPath: string): string {
  const lower = urlPath.toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.woff')) return 'woff';
  if (lower.endsWith('.otf')) return 'opentype';
  return 'truetype';
}

function encodeUrlPathSegments(urlPath: string): string {
  return urlPath
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Generates deterministic @font-face CSS rules for bundled and custom imported fonts
 * served through MediaServer (shared across workbench UI, preview iframe, Metal offscreen & Remotion MP4 export).
 */
export function buildFontFacesCss(fonts: readonly FontEntry[], mediaOrigin: string): string {
  if (!mediaOrigin || !fonts.length) return '';
  const base = mediaOrigin.replace(/\/+$/, '');
  const rules: string[] = [];
  const seen = new Set<string>();
  for (const f of fonts) {
    if (!f.urlPath || !f.family) continue;
    const key = `${f.family}::${f.urlPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const safeFamily = f.family.replace(/["'\\;{}<>]/g, '').trim();
    if (!safeFamily) continue;
    const url = `${base}/${encodeUrlPathSegments(f.urlPath)}`;
    const fmt = fontFormatFromPath(f.urlPath);
    rules.push(
      `@font-face { font-family: "${safeFamily}"; src: url("${url}") format("${fmt}"); font-weight: 100 900; font-style: normal; font-display: block; }`,
    );
  }
  return rules.join('\n');
}

/**
 * Merges bundled, custom-imported, and system font lists in priority order
 * while deduplicating entries by case-insensitive CSS `family`.
 */
export function mergeFontCatalog(
  builtin: readonly FontEntry[],
  custom: readonly FontEntry[] = [],
  system: readonly FontEntry[] = [],
): FontEntry[] {
  const merged: FontEntry[] = [];
  const seenFamilies = new Set<string>();

  const pushUnique = (list: readonly FontEntry[]) => {
    for (const entry of list) {
      const key = entry.family.trim().toLowerCase();
      if (!key || seenFamilies.has(key)) continue;
      seenFamilies.add(key);
      merged.push(entry);
    }
  };

  pushUnique(builtin);
  pushUnique(custom);
  pushUnique(system);
  return merged;
}

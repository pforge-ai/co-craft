import type { ColorLookId, MaskType } from './types';

export type TextStyleCategory = 'title' | 'caption';

export interface TextStylePreset {
  id: string;
  name: string;
  category: TextStyleCategory;
  description: string;
  previewBg: string;
  props: Record<string, unknown>;
}

export const TEXT_STYLE_CATEGORY_LABELS: Record<TextStyleCategory | 'all', string> = {
  all: '全部花字',
  title: '片头标题',
  caption: '动态字幕',
};

/**
 * 14 deterministic, ready-to-use title & caption typography presets.
 * Each preset explicitly resets competing visual flags so switching presets in Inspector is atomic and clean.
 */
export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  {
    id: 'cinema-clean',
    name: '极简电影字幕',
    category: 'caption',
    description: '细字重、微字距与底部纯净柔影，适合纪录片、叙事短片与电影感对白。',
    previewBg: 'linear-gradient(135deg, #0d1117 0%, #1d2633 100%)',
    props: {
      textStylePreset: 'cinema-clean',
      fontFamily: 'sans',
      fontWeight: 400,
      letterSpacing: 3,
      lineHeight: 1.32,
      color: '#f5f2eb',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 2,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.85)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'variety-pop-yellow',
    name: '综艺爆款亮黄',
    category: 'caption',
    description: '超粗双层黑底白边描边、高亮明黄填色与立体硬阴影，短视频高点击率花字。',
    previewBg: 'linear-gradient(135deg, #1b1726 0%, #3a2347 100%)',
    props: {
      textStylePreset: 'variety-pop-yellow',
      fontFamily: 'sans',
      fontWeight: 900,
      letterSpacing: 1.5,
      lineHeight: 1.2,
      color: '#ffe600',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: true,
      strokeWidth: 7,
      strokeColor: '#111111',
      doubleStroke: true,
      doubleStrokeColor: '#ffffff',
      doubleStrokeWidth: 12,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 4,
      shadowOffsetY: 6,
      shadowBlur: 0,
      shadowColor: 'rgba(0,0,0,0.92)',
      glowEnabled: false,
      wordHighlight: false,
      animation: 'pop',
    },
  },
  {
    id: 'neon-cyber',
    name: '赛博霓虹发光',
    category: 'title',
    description: '电光青蓝多层霓虹外发光与粗字重，适合科技发布、电竞赛博与夜景片头。',
    previewBg: 'linear-gradient(135deg, #050816 0%, #0b1f38 100%)',
    props: {
      textStylePreset: 'neon-cyber',
      fontFamily: 'sans',
      fontWeight: 800,
      letterSpacing: 4,
      lineHeight: 1.22,
      color: '#e0faff',
      italic: false,
      underline: false,
      textTransform: 'uppercase',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: true,
      strokeWidth: 1.5,
      strokeColor: '#00f0ff',
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowBlur: 18,
      shadowColor: 'rgba(0,216,255,0.85)',
      glowEnabled: true,
      glowColor: '#00d8ff',
      glowBlur: 26,
      wordHighlight: false,
    },
  },
  {
    id: 'capsule-highlight',
    name: '逐词胶囊高亮',
    category: 'caption',
    description: '开启逐词动态高亮与深色毛玻璃圆角胶囊底板，口播解说重点一眼聚焦。',
    previewBg: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
    props: {
      textStylePreset: 'capsule-highlight',
      fontFamily: 'sans',
      fontWeight: 700,
      letterSpacing: 0.5,
      lineHeight: 1.26,
      color: '#f8fafc',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: true,
      background: '#0f172a',
      bgOpacity: 0.78,
      bgPaddingX: 26,
      bgPaddingY: 12,
      bgRadius: 999,
      bgBorderColor: 'rgba(255,255,255,0.22)',
      bgBorderWidth: 1.5,
      bgBackdropBlur: 12,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: false,
      glowEnabled: false,
      wordHighlight: true,
      wordHighlightColor: '#fde047',
    },
  },
  {
    id: 'editorial-serif',
    name: '杂志大片衬线',
    category: 'title',
    description: '典雅人文衬线体、呼吸感宽字距与细分隔线，打造时尚杂志与品牌专题气场。',
    previewBg: 'linear-gradient(135deg, #1b1917 0%, #342f2a 100%)',
    props: {
      textStylePreset: 'editorial-serif',
      fontFamily: 'serif',
      fontWeight: 500,
      letterSpacing: 8,
      lineHeight: 1.35,
      color: '#faf6ef',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: 'editorial',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 3,
      shadowBlur: 18,
      shadowColor: 'rgba(0,0,0,0.48)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'news-breaking',
    name: '新闻快讯红条',
    category: 'caption',
    description: '高对比警报红底板配利落白粗字，适合突发快讯、核心结论与强提示横幅。',
    previewBg: 'linear-gradient(135deg, #270b0b 0%, #521313 100%)',
    props: {
      textStylePreset: 'news-breaking',
      fontFamily: 'sans',
      fontWeight: 800,
      letterSpacing: 1.5,
      lineHeight: 1.22,
      color: '#ffffff',
      italic: false,
      underline: false,
      textTransform: 'uppercase',
      template: '',
      bgEnabled: true,
      background: '#dc2626',
      bgOpacity: 0.96,
      bgPaddingX: 28,
      bgPaddingY: 10,
      bgRadius: 4,
      bgBorderColor: '#fca5a5',
      bgBorderWidth: 0,
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 2,
      shadowBlur: 6,
      shadowColor: 'rgba(0,0,0,0.38)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'documentary-warm',
    name: '纪录片暖白',
    category: 'caption',
    description: '温润暖纸白衬线字配克制深棕暗底，安静不抢画面，适合访谈与人文纪录。',
    previewBg: 'linear-gradient(135deg, #1b1611 0%, #2e251c 100%)',
    props: {
      textStylePreset: 'documentary-warm',
      fontFamily: 'serif',
      fontWeight: 500,
      letterSpacing: 2,
      lineHeight: 1.32,
      color: '#f7efe2',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: true,
      background: '#16120e',
      bgOpacity: 0.64,
      bgPaddingX: 24,
      bgPaddingY: 10,
      bgRadius: 6,
      bgBorderColor: 'rgba(247,239,226,0.18)',
      bgBorderWidth: 1,
      bgBackdropBlur: 4,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 2,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.55)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'tech-hud',
    name: '科技数据等宽',
    category: 'title',
    description: '等宽数据字体、荧光青发光与极细科技框线底板，适合参数评测与硬核科普。',
    previewBg: 'linear-gradient(135deg, #041118 0%, #092634 100%)',
    props: {
      textStylePreset: 'tech-hud',
      fontFamily: 'mono',
      fontWeight: 600,
      letterSpacing: 3,
      lineHeight: 1.24,
      color: '#38f8e2',
      italic: false,
      underline: false,
      textTransform: 'uppercase',
      template: '',
      bgEnabled: true,
      background: '#06131c',
      bgOpacity: 0.84,
      bgPaddingX: 24,
      bgPaddingY: 11,
      bgRadius: 4,
      bgBorderColor: 'rgba(56,248,226,0.55)',
      bgBorderWidth: 1.5,
      bgBackdropBlur: 6,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: false,
      glowEnabled: true,
      glowColor: '#22d3ee',
      glowBlur: 14,
      wordHighlight: false,
    },
  },
  {
    id: 'comic-impact',
    name: '漫剧张力描边',
    category: 'title',
    description: '超粗黑边与米白外廓双描边、热橙撞色与速度倾斜，适合漫剧高能爆发镜头。',
    previewBg: 'linear-gradient(135deg, #211008 0%, #4d1f0a 100%)',
    props: {
      textStylePreset: 'comic-impact',
      fontFamily: 'sans',
      fontWeight: 900,
      letterSpacing: 2,
      lineHeight: 1.18,
      color: '#ff7a00',
      italic: true,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: true,
      strokeWidth: 9,
      strokeColor: '#0b0b0d',
      doubleStroke: true,
      doubleStrokeColor: '#fffbeb',
      doubleStrokeWidth: 15,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 6,
      shadowOffsetY: 8,
      shadowBlur: 0,
      shadowColor: 'rgba(0,0,0,0.95)',
      glowEnabled: false,
      wordHighlight: false,
      animation: 'pop',
    },
  },
  {
    id: 'minimal-white-pill',
    name: '白底黑字极简标签',
    category: 'caption',
    description: '纯净亮白胶囊底板配炭黑粗字，清爽现代，适配浅色与深色实拍画面。',
    previewBg: 'linear-gradient(135deg, #334155 0%, #64748b 100%)',
    props: {
      textStylePreset: 'minimal-white-pill',
      fontFamily: 'sans',
      fontWeight: 700,
      letterSpacing: 0.5,
      lineHeight: 1.24,
      color: '#111827',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: true,
      background: '#ffffff',
      bgOpacity: 0.96,
      bgPaddingX: 26,
      bgPaddingY: 10,
      bgRadius: 999,
      bgBorderColor: 'rgba(17,24,39,0.1)',
      bgBorderWidth: 1,
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: false,
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'gold-prestige',
    name: '黑金奢华片头',
    category: 'title',
    description: '香槟金属光泽衬线字、宏大宽字距与暖金晕影，打造旗舰发布与盛典质感。',
    previewBg: 'linear-gradient(135deg, #0b0a09 0%, #241c11 100%)',
    props: {
      textStylePreset: 'gold-prestige',
      fontFamily: 'serif',
      fontWeight: 600,
      letterSpacing: 10,
      lineHeight: 1.3,
      color: '#f3d18c',
      italic: false,
      underline: false,
      textTransform: 'uppercase',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 24,
      shadowColor: 'rgba(180,124,32,0.58)',
      glowEnabled: true,
      glowColor: '#d9a441',
      glowBlur: 18,
      wordHighlight: false,
    },
  },
  {
    id: 'handwrite-vlog',
    name: '手写文艺 Vlog',
    category: 'caption',
    description: '温润楷体手写质感与轻暖焦糖影，适合旅行日记、探店与生活碎片独白。',
    previewBg: 'linear-gradient(135deg, #3c2f26 0%, #634d3d 100%)',
    props: {
      textStylePreset: 'handwrite-vlog',
      fontFamily: 'Kaiti SC',
      fontWeight: 500,
      letterSpacing: 2.5,
      lineHeight: 1.35,
      color: '#fff9ed',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: false,
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 3,
      shadowBlur: 12,
      shadowColor: 'rgba(84,52,28,0.75)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'outline-hollow',
    name: '潮流镂空描边字',
    category: 'title',
    description: '透明镂空字芯搭配利落粗白描边，透出背后动态视频画面，潮流感拉满。',
    previewBg: 'linear-gradient(135deg, #1d4ed8 0%, #7c3aed 100%)',
    props: {
      textStylePreset: 'outline-hollow',
      fontFamily: 'sans',
      fontWeight: 900,
      letterSpacing: 4,
      lineHeight: 1.18,
      color: '#ffffff',
      italic: false,
      underline: false,
      textTransform: 'uppercase',
      template: '',
      bgEnabled: false,
      background: 'transparent',
      bgBorderWidth: 0,
      bgBorderColor: 'transparent',
      bgBackdropBlur: 0,
      strokeEnabled: true,
      strokeWidth: 3.5,
      strokeColor: '#ffffff',
      doubleStroke: false,
      hollowText: true,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.45)',
      glowEnabled: false,
      wordHighlight: false,
    },
  },
  {
    id: 'karaoke-energy',
    name: '高能逐词弹跳',
    category: 'caption',
    description: '柔和圆体粗字、荧光绿逐词弹跳高亮与深色描边边框，高燃解说与节奏卡点首选。',
    previewBg: 'linear-gradient(135deg, #06281e 0%, #0e4532 100%)',
    props: {
      textStylePreset: 'karaoke-energy',
      fontFamily: 'rounded',
      fontWeight: 800,
      letterSpacing: 1,
      lineHeight: 1.24,
      color: '#ffffff',
      italic: false,
      underline: false,
      textTransform: 'none',
      template: '',
      bgEnabled: true,
      background: '#090d16',
      bgOpacity: 0.72,
      bgPaddingX: 24,
      bgPaddingY: 11,
      bgRadius: 16,
      bgBorderColor: 'rgba(74,222,128,0.45)',
      bgBorderWidth: 1.5,
      bgBackdropBlur: 8,
      strokeEnabled: true,
      strokeWidth: 3,
      strokeColor: '#052e16',
      doubleStroke: false,
      hollowText: false,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.72)',
      glowEnabled: false,
      wordHighlight: true,
      wordHighlightColor: '#4ade80',
    },
  },
];

export function getTextStylePreset(id: string | undefined | null): TextStylePreset | undefined {
  if (!id) return undefined;
  return TEXT_STYLE_PRESETS.find((item) => item.id === id);
}

// ────────────────────────────────────────────────────────────────────────────
// Cinema Color Look Presets (12 looks) + Deterministic .cube 3D LUT Parser
// ────────────────────────────────────────────────────────────────────────────

export type ColorLookCategory = 'cinema' | 'film' | 'stylized' | 'bw';

export const COLOR_LOOK_CATEGORY_LABELS: Record<ColorLookCategory | 'all', string> = {
  all: '全部调色',
  cinema: '电影调色',
  film: '胶片模拟',
  stylized: '风格化',
  bw: '黑白影像',
};

export interface ColorLookTintOverlay {
  background: string;
  mixBlendMode: 'soft-light' | 'overlay' | 'color' | 'multiply' | 'screen';
  opacity: number;
}

export interface ColorLookPreset {
  id: Exclude<ColorLookId, 'none'>;
  name: string;
  category: ColorLookCategory;
  description: string;
  swatch: [string, string, string];
  /** Neutral values: brightness=1, contrast=1, saturate=1, sepia=0, hueRotate=0 */
  filter: {
    brightness: number;
    contrast: number;
    saturate: number;
    sepia: number;
    hueRotate: number;
  };
  /** 5x4 SVG feColorMatrix (20 elements, sRGB) */
  colorMatrix: readonly number[];
  tintOverlay?: ColorLookTintOverlay;
}

export const IDENTITY_COLOR_MATRIX: readonly number[] = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

export const COLOR_LOOK_PRESETS: ColorLookPreset[] = [
  {
    id: 'cinema-teal-orange',
    name: '青橙电影 · Teal & Orange',
    category: 'cinema',
    description: '好莱坞经典肤色暖橙与暗部青蓝分离，强化画面层次与立体电影张力。',
    swatch: ['#0f4c5c', '#e36414', '#fb8b24'],
    filter: { brightness: 1.0, contrast: 1.12, saturate: 1.14, sepia: 0.06, hueRotate: -4 },
    colorMatrix: [
      1.18, -0.06, -0.08, 0, 0.015,
      -0.02, 1.04, 0.02, 0, 0.005,
      -0.09, 0.08, 1.12, 0, -0.025,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(135deg, rgba(14,116,144,0.36) 0%, rgba(234,88,12,0.28) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.55,
    },
  },
  {
    id: 'kodak-warm',
    name: '柯达暖胶片 · 2383',
    category: 'film',
    description: '温润奶油高光与浓郁琥珀暗部，致敬经典 35mm 柯达电影冲印质感。',
    swatch: ['#3c2214', '#c97b36', '#f4d399'],
    filter: { brightness: 1.02, contrast: 1.1, saturate: 1.08, sepia: 0.16, hueRotate: -3 },
    colorMatrix: [
      1.12, 0.05, -0.03, 0, 0.012,
      0.01, 1.04, -0.02, 0, 0.006,
      -0.05, -0.02, 0.92, 0, -0.015,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'radial-gradient(ellipse at 50% 35%, rgba(251,191,36,0.26), rgba(120,53,15,0.24) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.45,
    },
  },
  {
    id: 'fuji-fresh',
    name: '富士清透 · Classic Chrome',
    category: 'film',
    description: '干净透亮的青绿层次与克制肤色，适合城市街拍、自然风光与清爽日常。',
    swatch: ['#1e4d4f', '#4ea89b', '#d9f2ec'],
    filter: { brightness: 1.03, contrast: 1.06, saturate: 0.96, sepia: 0.02, hueRotate: 4 },
    colorMatrix: [
      0.95, 0.02, -0.02, 0, 0.005,
      -0.01, 1.07, 0.03, 0, 0.01,
      0.01, 0.04, 1.06, 0, 0.01,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(180deg, rgba(45,212,191,0.18) 0%, rgba(15,118,110,0.2) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.42,
    },
  },
  {
    id: 'wong-emerald',
    name: '王家卫港风 · 霓虹翠影',
    category: 'cinema',
    description: '浓郁复古祖母绿暗调搭配钨丝灯暖黄高光，营造迷离潮湿的都市夜色。',
    swatch: ['#0a2e25', '#2a7b5f', '#e0a938'],
    filter: { brightness: 0.97, contrast: 1.15, saturate: 1.12, sepia: 0.12, hueRotate: 8 },
    colorMatrix: [
      1.02, 0.04, -0.08, 0, -0.01,
      0.02, 1.12, -0.02, 0, 0.018,
      -0.06, 0.06, 0.86, 0, -0.015,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(160deg, rgba(16,185,129,0.28) 0%, rgba(217,119,6,0.24) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.58,
    },
  },
  {
    id: 'nolan-steel',
    name: '诺兰冷钢 · Steel Blue',
    category: 'cinema',
    description: '低饱和冷峻钢蓝基调与凌厉对比，适配科幻悬疑、建筑空间与硬核硬件。',
    swatch: ['#0f172a', '#334155', '#94a3b8'],
    filter: { brightness: 0.96, contrast: 1.18, saturate: 0.72, sepia: 0, hueRotate: -6 },
    colorMatrix: [
      0.86, 0.05, 0.04, 0, -0.02,
      0.03, 0.94, 0.06, 0, -0.01,
      0.04, 0.1, 1.08, 0, 0.015,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(180deg, rgba(56,189,248,0.16) 0%, rgba(15,23,42,0.34) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.45,
    },
  },
  {
    id: 'noir-bw',
    name: '经典银盐黑白 · Noir',
    category: 'bw',
    description: '电影级 Rec.709 亮度权重转黑白，深邃暗部与雕塑般银盐高光对比。',
    swatch: ['#09090b', '#52525b', '#f4f4f5'],
    filter: { brightness: 0.98, contrast: 1.24, saturate: 0, sepia: 0, hueRotate: 0 },
    colorMatrix: [
      0.26, 0.87, 0.09, 0, -0.08,
      0.26, 0.87, 0.09, 0, -0.08,
      0.26, 0.87, 0.09, 0, -0.08,
      0, 0, 0, 1, 0,
    ],
  },
  {
    id: 'airy-jp',
    name: '日系空气感 · Airy Film',
    category: 'film',
    description: '微抬暗部黑位、清澈淡蓝高光与柔润对比，呈现透明轻盈的日系写真。',
    swatch: ['#47687a', '#9fc5d6', '#eef6fa'],
    filter: { brightness: 1.07, contrast: 0.92, saturate: 0.88, sepia: 0.02, hueRotate: 3 },
    colorMatrix: [
      0.92, 0.03, 0.02, 0, 0.042,
      0.01, 0.97, 0.03, 0, 0.045,
      0.01, 0.04, 1.04, 0, 0.055,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(180deg, rgba(186,230,253,0.22) 0%, rgba(255,255,255,0.12) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.4,
    },
  },
  {
    id: 'vintage-vhs',
    name: '复古录像带 · 1988 VHS',
    category: 'stylized',
    description: '褪色黑位、略微偏暖洋红的模拟磁带色偏，一键唤起 90 年代怀旧氛围。',
    swatch: ['#3f2c38', '#9d6b6d', '#e5c199'],
    filter: { brightness: 1.0, contrast: 0.95, saturate: 0.84, sepia: 0.24, hueRotate: -8 },
    colorMatrix: [
      1.04, 0.08, 0.02, 0, 0.045,
      0.04, 0.94, 0.02, 0, 0.03,
      0.06, 0.02, 0.82, 0, 0.04,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(125deg, rgba(190,24,93,0.2) 0%, rgba(217,119,6,0.2) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.48,
    },
  },
  {
    id: 'obsidian-gold',
    name: '黑金奢华 · Obsidian Gold',
    category: 'cinema',
    description: '沉稳黑曜暗部与香槟金高光光泽，压低杂色蓝色，极适合高端商业与汽车硬件。',
    swatch: ['#0c0a09', '#926729', '#f3d18c'],
    filter: { brightness: 0.96, contrast: 1.18, saturate: 0.88, sepia: 0.18, hueRotate: -4 },
    colorMatrix: [
      1.12, 0.06, -0.04, 0, -0.025,
      0.04, 1.02, -0.04, 0, -0.022,
      -0.04, -0.04, 0.82, 0, -0.03,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'radial-gradient(ellipse at 50% 40%, rgba(245,158,11,0.22), rgba(9,9,11,0.34) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.5,
    },
  },
  {
    id: 'cyber-neon',
    name: '赛博霓虹 · Cyber Split',
    category: 'stylized',
    description: '高饱和霓虹洋红与电光青蓝碰撞，适合科幻夜景、音乐 MV 与动感转场。',
    swatch: ['#0e7490', '#9333ea', '#f43f5e'],
    filter: { brightness: 1.0, contrast: 1.16, saturate: 1.32, sepia: 0, hueRotate: -10 },
    colorMatrix: [
      1.18, -0.08, 0.14, 0, -0.01,
      -0.06, 0.96, 0.1, 0, 0.005,
      0.12, 0.06, 1.2, 0, 0.02,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(135deg, rgba(6,182,212,0.34) 0%, rgba(217,70,239,0.32) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.52,
    },
  },
  {
    id: 'warm-documentary',
    name: '纪录片自然暖调',
    category: 'cinema',
    description: '忠实还原自然肤色与微暖日光感，温和对比，适合人物专访与知识口播。',
    swatch: ['#2d241e', '#8c6d53', '#e8d8c3'],
    filter: { brightness: 1.01, contrast: 1.06, saturate: 1.02, sepia: 0.08, hueRotate: -2 },
    colorMatrix: [
      1.06, 0.02, -0.01, 0, 0.006,
      0.01, 1.02, -0.01, 0, 0.003,
      -0.02, -0.01, 0.96, 0, -0.008,
      0, 0, 0, 1, 0,
    ],
  },
  {
    id: 'pastel-dream',
    name: '梦幻粉彩 · Pastel Dream',
    category: 'stylized',
    description: '柔和暗部与微甜樱粉薰衣草光晕，低反差奶油质感，适合治愈系与美妆 Vlog。',
    swatch: ['#6d597a', '#e5989b', '#ffcdb2'],
    filter: { brightness: 1.06, contrast: 0.92, saturate: 0.96, sepia: 0.06, hueRotate: -6 },
    colorMatrix: [
      1.02, 0.04, 0.04, 0, 0.038,
      0.02, 0.95, 0.03, 0, 0.028,
      0.05, 0.02, 1.02, 0, 0.045,
      0, 0, 0, 1, 0,
    ],
    tintOverlay: {
      background: 'linear-gradient(145deg, rgba(244,114,182,0.22) 0%, rgba(167,139,250,0.22) 100%)',
      mixBlendMode: 'soft-light',
      opacity: 0.46,
    },
  },
];

export function getColorLookPreset(id: ColorLookId | string | undefined | null): ColorLookPreset | undefined {
  if (!id || id === 'none') return undefined;
  return COLOR_LOOK_PRESETS.find((item) => item.id === id);
}

/**
 * Linearly interpolates a 5x4 color matrix between IDENTITY_COLOR_MATRIX and `target`
 * according to `intensityPercent` (0..100).
 */
export function interpolateColorMatrix(target: readonly number[], intensityPercent = 100): number[] {
  const t = Math.max(0, Math.min(1, Number(intensityPercent) / 100));
  if (!Array.isArray(target) || target.length !== 20) return [...IDENTITY_COLOR_MATRIX];
  const out = new Array<number>(20);
  for (let i = 0; i < 20; i++) {
    const base = IDENTITY_COLOR_MATRIX[i];
    const dest = Number.isFinite(target[i]) ? target[i] : base;
    out[i] = Number((base + (dest - base) * t).toFixed(5));
  }
  // Always keep alpha channel uncorrupted
  out[15] = 0;
  out[16] = 0;
  out[17] = 0;
  out[18] = 1;
  out[19] = 0;
  return out;
}

/**
 * Builds an interpolated CSS filter string from a ColorLookPreset (for AdjustmentLayer backdropFilter).
 */
export function buildColorLookCssFilter(lookId: ColorLookId | string | undefined, intensityPercent = 100): string {
  const preset = getColorLookPreset(lookId);
  if (!preset) return '';
  const t = Math.max(0, Math.min(1, Number(intensityPercent) / 100));
  if (t <= 0.001) return '';
  const f = preset.filter;
  const parts: string[] = [];
  const br = 1 + (f.brightness - 1) * t;
  const ct = 1 + (f.contrast - 1) * t;
  const st = 1 + (f.saturate - 1) * t;
  const sp = f.sepia * t;
  const hr = f.hueRotate * t;
  if (Math.abs(br - 1) > 0.005) parts.push(`brightness(${br.toFixed(3)})`);
  if (Math.abs(ct - 1) > 0.005) parts.push(`contrast(${ct.toFixed(3)})`);
  if (Math.abs(st - 1) > 0.005) parts.push(`saturate(${st.toFixed(3)})`);
  if (sp > 0.005) parts.push(`sepia(${sp.toFixed(3)})`);
  if (Math.abs(hr) > 0.2) parts.push(`hue-rotate(${hr.toFixed(1)}deg)`);
  return parts.join(' ');
}

export interface ParsedCubeLut {
  name: string;
  size: number;
  matrix: number[];
}

function solveLinear4x4(A: number[][], b: number[]): number[] {
  const n = 4;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) {
      return [0, 0, 0, 0];
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return [M[0][n], M[1][n], M[2][n], M[3][n]];
}

function sampleCube3D(
  table: Float32Array,
  size: number,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const maxIdx = size - 1;
  const rf = Math.max(0, Math.min(maxIdx, r * maxIdx));
  const gf = Math.max(0, Math.min(maxIdx, g * maxIdx));
  const bf = Math.max(0, Math.min(maxIdx, b * maxIdx));
  const r0 = Math.floor(rf);
  const g0 = Math.floor(gf);
  const b0 = Math.floor(bf);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);
  const dr = rf - r0;
  const dg = gf - g0;
  const db = bf - b0;

  const at = (ri: number, gi: number, bi: number, ch: number) =>
    table[(ri + gi * size + bi * size * size) * 3 + ch];

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c000 = at(r0, g0, b0, ch);
    const c100 = at(r1, g0, b0, ch);
    const c010 = at(r0, g1, b0, ch);
    const c110 = at(r1, g1, b0, ch);
    const c001 = at(r0, g0, b1, ch);
    const c101 = at(r1, g0, b1, ch);
    const c011 = at(r0, g1, b1, ch);
    const c111 = at(r1, g1, b1, ch);

    const c00 = c000 + (c100 - c000) * dr;
    const c10 = c010 + (c110 - c010) * dr;
    const c01 = c001 + (c101 - c001) * dr;
    const c11 = c011 + (c111 - c011) * dr;
    const c0 = c00 + (c10 - c00) * dg;
    const c1 = c01 + (c11 - c01) * dg;
    out[ch] = c0 + (c1 - c0) * db;
  }
  return out;
}

/**
 * Parses standard Adobe .cube 3D (or 1D) LUT text into a deterministic 20-element 5x4 SVG feColorMatrix.
 * Samples corners, mid-gray, and a regular 5x5x5 lattice (trilinearly interpolated) and fits the exact
 * least-squares affine transform so browser preview and headless Remotion MP4 export stay 100% frame-identical.
 */
export function parseCubeLutToColorMatrix(cubeText: string, name?: string): ParsedCubeLut {
  if (typeof cubeText !== 'string' || !cubeText.trim()) {
    throw new Error('LUT 文件内容为空');
  }

  let title = '';
  let size3d = 0;
  let size1d = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  const lines = cubeText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^TITLE\b/i.test(line)) {
      const m = line.match(/^TITLE\s+"?([^"]*)"?/i);
      if (m && m[1]) title = m[1].trim();
      continue;
    }
    if (/^LUT_3D_SIZE\b/i.test(line)) {
      const n = Number(line.split(/\s+/)[1]);
      if (Number.isInteger(n) && n >= 2 && n <= 129) size3d = n;
      continue;
    }
    if (/^LUT_1D_SIZE\b/i.test(line)) {
      const n = Number(line.split(/\s+/)[1]);
      if (Number.isInteger(n) && n >= 2 && n <= 65536) size1d = n;
      continue;
    }
    if (/^DOMAIN_MIN\b/i.test(line)) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (/^DOMAIN_MAX\b/i.test(line)) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    // Skip other metadata directives
    if (/^[A-Z_]+/.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  const resolvedName = (name || title || 'Custom LUT').trim();
  const sampleCount = Math.floor(values.length / 3);

  // Infer 3D size if header omitted LUT_3D_SIZE
  if (!size3d && !size1d && sampleCount >= 8) {
    const cbrt = Math.round(Math.cbrt(sampleCount));
    if (cbrt * cbrt * cbrt === sampleCount) size3d = cbrt;
  }

  if (size3d >= 2) {
    const expected = size3d * size3d * size3d;
    if (sampleCount < expected) {
      throw new Error(`.cube 3D LUT 数据不完整（期望 ${expected} 组，实际 ${sampleCount} 组）`);
    }
    const table = new Float32Array(expected * 3);
    for (let i = 0; i < expected * 3; i++) table[i] = values[i];

    const spanR = Math.max(1e-6, domainMax[0] - domainMin[0]);
    const spanG = Math.max(1e-6, domainMax[1] - domainMin[1]);
    const spanB = Math.max(1e-6, domainMax[2] - domainMin[2]);

    // Fit affine 5x4 color matrix over 5x5x5 grid (includes all 8 corners + mid-gray (0.5, 0.5, 0.5))
    const grid = [0, 0.25, 0.5, 0.75, 1];
    const XtX: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const XtY: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];

    for (const r of grid) {
      for (const g of grid) {
        for (const b of grid) {
          const nr = (r - domainMin[0]) / spanR;
          const ng = (g - domainMin[1]) / spanG;
          const nb = (b - domainMin[2]) / spanB;
          const [or, og, ob] = sampleCube3D(table, size3d, nr, ng, nb);
          // Slightly weight mid-gray and neutral axis so skin/midtones stay accurate
          const isNeutral = r === g && g === b;
          const w = isNeutral ? 2.0 : 1.0;
          const x = [r, g, b, 1];
          for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) {
              XtX[i][j] += w * x[i] * x[j];
            }
            XtY[0][i] += w * x[i] * or;
            XtY[1][i] += w * x[i] * og;
            XtY[2][i] += w * x[i] * ob;
          }
        }
      }
    }

    const rowR = solveLinear4x4(XtX, XtY[0]);
    const rowG = solveLinear4x4(XtX, XtY[1]);
    const rowB = solveLinear4x4(XtX, XtY[2]);
    const round = (v: number) => Number((Number.isFinite(v) ? v : 0).toFixed(5));
    const matrix = [
      round(rowR[0]), round(rowR[1]), round(rowR[2]), 0, round(rowR[3]),
      round(rowG[0]), round(rowG[1]), round(rowG[2]), 0, round(rowG[3]),
      round(rowB[0]), round(rowB[1]), round(rowB[2]), 0, round(rowB[3]),
      0, 0, 0, 1, 0,
    ];
    return { name: resolvedName, size: size3d, matrix };
  }

  if (size1d >= 2 && sampleCount >= size1d) {
    // 1D LUT fallback: fit per-channel linear slope + offset
    const fitChannel = (ch: number): [number, number] => {
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      const steps = 16;
      for (let k = 0; k <= steps; k++) {
        const x = k / steps;
        const pos = x * (size1d - 1);
        const i0 = Math.floor(pos);
        const i1 = Math.min(size1d - 1, i0 + 1);
        const frac = pos - i0;
        const y = values[i0 * 3 + ch] * (1 - frac) + values[i1 * 3 + ch] * frac;
        sx += x;
        sy += y;
        sxx += x * x;
        sxy += x * y;
      }
      const n = steps + 1;
      const denom = n * sxx - sx * sx;
      const slope = Math.abs(denom) < 1e-8 ? 1 : (n * sxy - sx * sy) / denom;
      const offset = (sy - slope * sx) / n;
      return [Number(slope.toFixed(5)), Number(offset.toFixed(5))];
    };
    const [sr, or] = fitChannel(0);
    const [sg, og] = fitChannel(1);
    const [sb, ob] = fitChannel(2);
    return {
      name: resolvedName,
      size: size1d,
      matrix: [
        sr, 0, 0, 0, or,
        0, sg, 0, 0, og,
        0, 0, sb, 0, ob,
        0, 0, 0, 1, 0,
      ],
    };
  }

  throw new Error('无法解析 .cube LUT 文件，请确认包含有效的 LUT_3D_SIZE 与 RGB 采样表');
}

// ────────────────────────────────────────────────────────────────────────────
// 18 Parametric Vector Stickers & Hand-Drawn RoughJS Annotations
// ────────────────────────────────────────────────────────────────────────────

export type StickerCategory = 'annotation' | 'hud' | 'badge';

export const STICKER_CATEGORY_LABELS: Record<StickerCategory | 'all', string> = {
  all: '全部贴纸',
  annotation: '手绘标注',
  hud: '镜头 HUD',
  badge: '角标装饰',
};

export interface StickerCatalogItem {
  id: string;
  name: string;
  category: StickerCategory;
  description: string;
  defaultColor: string;
  defaultAccent: string;
  defaultText?: string;
  defaultDurationSeconds: number;
  keywords: string[];
}

export const STICKER_CATALOG: StickerCatalogItem[] = [
  // ── Annotation (6) ──
  {
    id: 'arrow-sketch',
    name: '手绘箭头',
    category: 'annotation',
    description: 'RoughJS 确定性手绘弧线箭头，逐笔划出指向画面核心焦点。',
    defaultColor: '#ef4444',
    defaultAccent: '#fde047',
    defaultText: '',
    defaultDurationSeconds: 3.5,
    keywords: ['手绘', '箭头', '指向', '标注', '重点', 'arrow'],
  },
  {
    id: 'circle-highlight',
    name: '高亮红圈',
    category: 'annotation',
    description: '手绘马克笔双圈强调，快速圈定界面按钮或画面细节。',
    defaultColor: '#ef4444',
    defaultAccent: '#fca5a5',
    defaultDurationSeconds: 3.5,
    keywords: ['红圈', '圈选', '手绘', '标注', '高亮', 'circle'],
  },
  {
    id: 'underline-marker',
    name: '荧光下划线',
    category: 'annotation',
    description: '双道手绘马克笔下划线从左至右快速划出，强化关键词。',
    defaultColor: '#facc15',
    defaultAccent: '#fb923c',
    defaultDurationSeconds: 3.5,
    keywords: ['下划线', '马克笔', '手绘', '标注', 'underline'],
  },
  {
    id: 'highlighter-bar',
    name: '荧光涂抹条',
    category: 'annotation',
    description: '半透明霓虹荧光笔涂抹高光条，横向扫出信息重点区域。',
    defaultColor: '#fde047',
    defaultAccent: '#f59e0b',
    defaultText: '',
    defaultDurationSeconds: 3.5,
    keywords: ['荧光笔', '涂抹', '高亮', '标注', 'highlighter'],
  },
  {
    id: 'focus-bracket',
    name: '放大聚焦框',
    category: 'annotation',
    description: '四角精密对焦框与中心准星，动态收拢锁定主体。',
    defaultColor: '#38bdf8',
    defaultAccent: '#e0f2fe',
    defaultText: 'FOCUS LOCK',
    defaultDurationSeconds: 4,
    keywords: ['聚焦', '取景框', '对焦', '放大', 'bracket'],
  },
  {
    id: 'step-badge',
    name: '步骤序号徽章',
    category: 'annotation',
    description: '手绘外圈与醒目序号徽章，适合教程拆解与多步骤流程。',
    defaultColor: '#3b82f6',
    defaultAccent: '#ffffff',
    defaultText: '01',
    defaultDurationSeconds: 4,
    keywords: ['步骤', '序号', '徽章', '数字', '教程', 'step'],
  },

  // ── HUD (6) ──
  {
    id: 'rec-hud',
    name: 'REC 相机取景框',
    category: 'hud',
    description: '专业摄影机取景角标、闪烁 REC 红点与实时帧同步时间码。',
    defaultColor: '#f8fafc',
    defaultAccent: '#ef4444',
    defaultText: 'REC · 4K 30FPS',
    defaultDurationSeconds: 6,
    keywords: ['相机', '录像', 'REC', '取景框', 'HUD', '摄影机'],
  },
  {
    id: 'tc-stamp',
    name: '时间码角标',
    category: 'hud',
    description: '极简监视器实时时间码印记，随时间轴逐帧精准递增。',
    defaultColor: '#f8fafc',
    defaultAccent: '#22d3ee',
    defaultText: 'CAM A',
    defaultDurationSeconds: 6,
    keywords: ['时间码', 'TC', '角标', '监视器', 'HUD'],
  },
  {
    id: 'film-frame',
    name: '胶片边框',
    category: 'hud',
    description: '35mm 电影胶片齿孔暗边与片号刻字，一键叠加复古影院框。',
    defaultColor: '#f59e0b',
    defaultAccent: '#09090b',
    defaultText: 'KODAK 5219 · 35MM',
    defaultDurationSeconds: 6,
    keywords: ['胶片', '边框', '齿孔', '35mm', '电影', 'film'],
  },
  {
    id: 'progress-bar',
    name: '底部进度条',
    category: 'hud',
    description: '平滑同步片段时长的章节播放进度条，适合知识视频与产品演示。',
    defaultColor: '#38bdf8',
    defaultAccent: '#f8fafc',
    defaultText: 'CHAPTER 01',
    defaultDurationSeconds: 6,
    keywords: ['进度条', '章节', '底部', '播放', 'progress'],
  },
  {
    id: 'audio-bars',
    name: '波形装饰条',
    category: 'hud',
    description: '16 段帧确定性律动频谱条，适合播客切片、旁白与音乐卡点。',
    defaultColor: '#34d399',
    defaultAccent: '#38bdf8',
    defaultText: 'STEREO',
    defaultDurationSeconds: 5,
    keywords: ['波形', '音频', '频谱', '律动', '播客', 'audio'],
  },
  {
    id: 'divider-line',
    name: '极简分割线',
    category: 'hud',
    description: '由中心对称展开的细线与菱形章节锚点，极简结构分隔。',
    defaultColor: '#e2e8f0',
    defaultAccent: '#60a5fa',
    defaultText: 'SECTION',
    defaultDurationSeconds: 4,
    keywords: ['分割线', '线条', '极简', '章节', 'divider'],
  },

  // ── Badge (6) ──
  {
    id: 'speech-bubble',
    name: '对话气泡',
    category: 'badge',
    description: '手绘风格漫画对话气泡，弹性弹出趣味吐槽或旁白注释。',
    defaultColor: '#ffffff',
    defaultAccent: '#0f172a',
    defaultText: '重点看这里！',
    defaultDurationSeconds: 3.5,
    keywords: ['气泡', '对话', '漫画', '弹幕', '注释', 'bubble'],
  },
  {
    id: 'sparkle-star',
    name: '闪烁星芒',
    category: 'badge',
    description: '三组四角高光星芒轻盈呼吸闪烁，点亮高光物品与转折点。',
    defaultColor: '#fef08a',
    defaultAccent: '#ffffff',
    defaultDurationSeconds: 3,
    keywords: ['星芒', '闪烁', '高光', '星星', '装饰', 'sparkle'],
  },
  {
    id: 'alert-tag',
    name: '警告提示牌',
    category: 'badge',
    description: '高识别度警示三角与斜纹警戒边条，突出避坑与风险提醒。',
    defaultColor: '#f59e0b',
    defaultAccent: '#111827',
    defaultText: '注意细节',
    defaultDurationSeconds: 3.5,
    keywords: ['警告', '提示', '避坑', '注意', '标牌', 'alert'],
  },
  {
    id: 'featured-pill',
    name: '点赞推荐标签',
    category: 'badge',
    description: '带扫光流彩动效的胶囊推荐角标，适合好物测评与必看亮点。',
    defaultColor: '#ec4899',
    defaultAccent: '#fef08a',
    defaultText: '★ 强烈推荐',
    defaultDurationSeconds: 3.5,
    keywords: ['点赞', '推荐', '胶囊', '标签', '精选', 'featured'],
  },
  {
    id: 'location-pin',
    name: '定位坐标针',
    category: 'badge',
    description: '涟漪雷达定位针与城市经纬度标牌，适合旅行 Vlog 与地点切换。',
    defaultColor: '#ef4444',
    defaultAccent: '#ffffff',
    defaultText: 'SHANGHAI · 31.2°N',
    defaultDurationSeconds: 4,
    keywords: ['定位', '坐标', '地图', '旅行', '地点', 'location'],
  },
  {
    id: 'countdown-ring',
    name: '倒计时圆环',
    category: 'badge',
    description: '精准同步帧率的环形读秒倒计时，适合高能开场与悬念揭晓。',
    defaultColor: '#38bdf8',
    defaultAccent: '#f8fafc',
    defaultText: '3',
    defaultDurationSeconds: 3,
    keywords: ['倒计时', '圆环', '计时', '开场', 'countdown'],
  },
];

export function getStickerSpec(id: string | undefined | null): StickerCatalogItem | undefined {
  if (!id) return undefined;
  return STICKER_CATALOG.find((item) => item.id === id);
}

// ────────────────────────────────────────────────────────────────────────────
// 6 Mask Presets Metadata
// ────────────────────────────────────────────────────────────────────────────

export interface MaskPresetSpec {
  id: MaskType;
  name: string;
  description: string;
  defaultProps: {
    maskType: MaskType;
    maskX: number;
    maskY: number;
    maskWidth: number;
    maskHeight: number;
    maskRotation: number;
    maskRadius: number;
    maskFeather: number;
    maskInvert: boolean;
  };
}

export const MASK_PRESETS: MaskPresetSpec[] = [
  {
    id: 'none',
    name: '无遮罩',
    description: '显示完整画面区域。',
    defaultProps: {
      maskType: 'none',
      maskX: 50,
      maskY: 50,
      maskWidth: 100,
      maskHeight: 100,
      maskRotation: 0,
      maskRadius: 0,
      maskFeather: 0,
      maskInvert: false,
    },
  },
  {
    id: 'rect',
    name: '矩形画框',
    description: '支持圆角、羽化与任意角度的矩形局部裁切，适合分屏与画中画。',
    defaultProps: {
      maskType: 'rect',
      maskX: 50,
      maskY: 50,
      maskWidth: 68,
      maskHeight: 68,
      maskRotation: 0,
      maskRadius: 6,
      maskFeather: 0,
      maskInvert: false,
    },
  },
  {
    id: 'ellipse',
    name: '椭圆 / 圆形',
    description: '圆形人像口播窗、望远镜聚焦或柔和晕影羽化过渡。',
    defaultProps: {
      maskType: 'ellipse',
      maskX: 50,
      maskY: 50,
      maskWidth: 55,
      maskHeight: 75,
      maskRotation: 0,
      maskRadius: 0,
      maskFeather: 4,
      maskInvert: false,
    },
  },
  {
    id: 'linear',
    name: '线性羽化',
    description: '单侧柔和渐变隐去，适合天空合成、上下融合与平滑分屏。',
    defaultProps: {
      maskType: 'linear',
      maskX: 50,
      maskY: 50,
      maskWidth: 50,
      maskHeight: 100,
      maskRotation: 0,
      maskRadius: 0,
      maskFeather: 16,
      maskInvert: false,
    },
  },
  {
    id: 'diamond',
    name: '菱形切角',
    description: '几何菱形遮罩窗口，打造凌厉杂志拼贴与动感开场。',
    defaultProps: {
      maskType: 'diamond',
      maskX: 50,
      maskY: 50,
      maskWidth: 66,
      maskHeight: 78,
      maskRotation: 0,
      maskRadius: 0,
      maskFeather: 2,
      maskInvert: false,
    },
  },
  {
    id: 'star',
    name: '星形遮罩',
    description: '五角星形趣味裁切，适合高能花字底景、综艺特写与趣味转场。',
    defaultProps: {
      maskType: 'star',
      maskX: 50,
      maskY: 50,
      maskWidth: 62,
      maskHeight: 82,
      maskRotation: 0,
      maskRadius: 0,
      maskFeather: 2,
      maskInvert: false,
    },
  },
];

export function getMaskPreset(id: MaskType | string | undefined | null): MaskPresetSpec | undefined {
  if (!id) return undefined;
  return MASK_PRESETS.find((item) => item.id === id);
}

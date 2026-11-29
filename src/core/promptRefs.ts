import type { Asset, CanvasGeneratorAction, CanvasGeneratorInputSlot } from './types';

export type PromptRefKind = 'image' | 'video' | 'audio';

export interface IndexedPromptRef {
  kind: PromptRefKind;
  /** 1-based index within its modality (图1, 视频1, 音频1) */
  index: number;
  /** Canonical mention token inserted into prompts, e.g. "@图1", "@视频1", "@音频1" */
  token: string;
  /** Short badge label without @, e.g. "图1", "视频1", "音频1" */
  shortLabel: string;
  /** Display name of the underlying asset / node */
  label: string;
  slot?: CanvasGeneratorInputSlot;
  assetId?: string;
  nodeKey?: string;
  thumbSrc?: string;
  is3DPrevis?: boolean;
}

export interface DirectorPromptTemplate {
  id: string;
  label: string;
  hint: string;
  prompt: string;
}

export type PromptTranslationTarget =
  | 'minimax'
  | 'ark'
  | 'dashscope-wan'
  | 'dashscope-kling'
  | 'generic';

/**
 * Detects whether a video/image asset originates from CoCraft's 3D Spatial Stage / Director Studio.
 */
export function is3DPrevisAsset(asset: Pick<Asset, 'name' | 'kind' | 'tags' | 'derivedFrom'> | undefined): boolean {
  if (!asset) return false;
  if (
    asset.tags?.some((t) =>
      /^(3d-previs|spatial-stage|3d-director|3d-bake|3D预演视频|3D镜头素材|空间运镜驱动)$/i.test(t),
    )
  ) {
    return true;
  }
  if (
    asset.derivedFrom?.some(
      (d) =>
        d.via === 'capture-3d' ||
        d.via === 'bake-3d-video' ||
        /3d|空间摄影棚|导演棚|预演/i.test(d.note || ''),
    )
  ) {
    return true;
  }
  return /3d\s*预演|白模|导演棚|空间摄影棚|\(\s*\d+(?:\.\d+)?s\s*预演/i.test(asset.name || '');
}

/**
 * Assigns deterministic 1-based `@图N` / `@视频N` / `@音频N` tokens matching the exact
 * array ordering submitted to provider drivers (`referenceAssetIds`, `referenceVideoAssetIds`, `referenceAudioAssetIds`).
 */
export function buildIndexedPromptRefs(
  items: Array<{
    kind: PromptRefKind;
    label: string;
    slot?: CanvasGeneratorInputSlot;
    assetId?: string;
    nodeKey?: string;
    thumbSrc?: string;
    is3DPrevis?: boolean;
  }>,
): IndexedPromptRef[] {
  let imgIdx = 0;
  let vidIdx = 0;
  let audIdx = 0;
  const out: IndexedPromptRef[] = [];
  const seenKeys = new Set<string>();

  for (const item of items) {
    const dedupeKey = item.assetId ? `${item.kind}:${item.assetId}` : item.nodeKey ? `${item.kind}:${item.nodeKey}` : '';
    if (dedupeKey && seenKeys.has(dedupeKey)) continue;
    if (dedupeKey) seenKeys.add(dedupeKey);

    if (item.kind === 'image') {
      imgIdx += 1;
      out.push({
        ...item,
        index: imgIdx,
        shortLabel: `图${imgIdx}`,
        token: `@图${imgIdx}`,
      });
    } else if (item.kind === 'video') {
      vidIdx += 1;
      out.push({
        ...item,
        index: vidIdx,
        shortLabel: `视频${vidIdx}`,
        token: `@视频${vidIdx}`,
      });
    } else {
      audIdx += 1;
      out.push({
        ...item,
        index: audIdx,
        shortLabel: `音频${audIdx}`,
        token: `@音频${audIdx}`,
      });
    }
  }
  return out;
}

/**
 * Generates concise, high-hit-rate director prompt starter templates tailored to the
 * exact attached media combination (e.g. 3D previs video, image + video, image + video + audio, multi-image).
 */
export function suggestDirectorPromptTemplates(opts: {
  use: 'image' | 'video' | 'speech';
  action?: CanvasGeneratorAction;
  refs: readonly IndexedPromptRef[];
  hasLastFrame?: boolean;
}): DirectorPromptTemplate[] {
  const { use, action, refs, hasLastFrame } = opts;
  if (use === 'speech') return [];

  const imgs = refs.filter((r) => r.kind === 'image');
  const vids = refs.filter((r) => r.kind === 'video');
  const auds = refs.filter((r) => r.kind === 'audio');
  const has3DVideo = vids.some((v) => v.is3DPrevis);

  if (action === 'motion-transfer' || action === 'character-replace' || action === 'lip-sync') {
    return [];
  }

  if (use === 'video') {
    // 1. Mixed omni-modal: Video + Image (+ optional Audio)
    if (vids.length > 0 && imgs.length > 0) {
      const v1 = vids[0].token;
      const i1 = imgs[0].token;
      const i2 = imgs[1]?.token;
      const a1 = auds[0]?.token;
      const audioTail = a1 ? `，并贴合 ${a1} 的情绪节奏与声音氛围` : '';

      if (has3DVideo) {
        return [
          {
            id: '3d-cam-img-look',
            label: '3D 运镜 + 图风格',
            hint: '按 3D 预演运镜，用参考图写实风格重绘',
            prompt: i2
              ? `严格遵循 ${v1} 的镜头运镜轨迹、景别与空间透视，将画面主体参考 ${i1}、环境与光影参考 ${i2} 重绘为写实电影画面${audioTail}，构图稳定流畅。`
              : `严格遵循 ${v1} 的镜头运镜轨迹、景别与空间构图，以 ${i1} 的写实材质、光影与美术风格重新渲染整段画面${audioTail}，电影级细节。`,
          },
          {
            id: '3d-cam-subject-in',
            label: '主体置入 3D 场景',
            hint: '把图1主体放进 3D 预演镜头中运动',
            prompt: `以 ${v1} 的相机运动与场景布局为基础，让 ${i1} 中的主体自然出现在画面中并连贯运动${audioTail}，真实光照阴影一致。`,
          },
          {
            id: '3d-cinematic-night',
            label: '雨夜电影大片',
            hint: '3D 构图转黄昏/夜景氛围大片',
            prompt: `保留 ${v1} 的全部运镜路径与建筑/物体比例，融合 ${i1} 的视觉风格，呈现黄昏雨夜霓虹反光的电影级航拍/实拍画面${audioTail}。`,
          },
        ];
      }

      return [
        {
          id: 'vid-motion-img-style',
          label: '按视频运镜 + 图风格',
          hint: '复刻参考视频运镜，采用参考图外观',
          prompt: i2
            ? `参考 ${v1} 的镜头运动与节奏，保留 ${i1} 的主体外观与 ${i2} 的场景光影风格${audioTail}，电影质感连贯流畅。`
            : `参考 ${v1} 的镜头运镜与动态节奏，将画面主体与美术风格统一为 ${i1}${audioTail}，电影质感自然流畅。`,
        },
        {
          id: 'vid-subject-swap',
          label: '视频主体/风格重绘',
          hint: '保留原视频动态，替换主角或场景风格',
          prompt: `保持 ${v1} 的主体动作与镜头轨迹不变，参考 ${i1} 重塑角色外观与环境氛围${audioTail}，真实物理光影。`,
        },
        ...(a1
          ? [
              {
                id: 'omni-beat-sync',
                label: '全模态声画踩点',
                hint: '融合画面、视频运镜与音频节奏',
                prompt: `结合 ${i1} 的主体与画面风格、${v1} 的动态运镜，并紧密跟随 ${a1} 的节拍与情绪推进镜头，电影级音画同步。`,
              },
            ]
          : []),
      ];
    }

    // 2. Video-only (V2V / 3D Previs -> Realistic Film!)
    if (vids.length > 0 && imgs.length === 0) {
      const v1 = vids[0].token;
      const a1 = auds[0]?.token;
      const audioTail = a1 ? `，氛围与节奏紧贴 ${a1}` : '';
      if (has3DVideo) {
        return [
          {
            id: '3d-to-real-cinema',
            label: '白模转写实电影',
            hint: '保留 3D 预演运镜，转为真实质感大片',
            prompt: `严格遵循 ${v1} 的镜头运镜轨迹、建筑/物体空间布局与运动节奏，将 3D 白模完全重绘为写实电影画面，自然黄金时刻阳光、真实建筑纹理与大气景深${audioTail}。`,
          },
          {
            id: '3d-to-cyber-night',
            label: '3D 转赛博雨夜',
            hint: '保留运镜转为夜景霓虹质感',
            prompt: `保持 ${v1} 的全部相机运动与构图透视，将其转化为细雨微光下的现代夜景电影镜头，湿润反光路面与柔和霓虹灯光层次丰富${audioTail}。`,
          },
          {
            id: '3d-to-miniature',
            label: '移轴微缩 / 建筑美学',
            hint: '极简建筑摄影与柔和棚光质感',
            prompt: `延续 ${v1} 的完整镜头运动，渲染为高精细实体建筑模型与柔和自然日光质感，浅景深电影级光影过渡${audioTail}。`,
          },
        ];
      }
      return [
        {
          id: 'v2v-cinematic-restyle',
          label: '视频写实重绘',
          hint: '保留原视频运镜与动作，升级电影画质',
          prompt: `保留 ${v1} 的核心主体动作与镜头运动轨迹，重绘为高对比度胶片电影质感，光影细腻自然${audioTail}。`,
        },
        {
          id: 'v2v-anime-style',
          label: '转国风 / 动画风格',
          hint: '将参考视频转为精致二维动画',
          prompt: `严格跟随 ${v1} 的运镜与人物动作节奏，重绘为高水准剧场版动画风格，笔触干净、光影富有层次${audioTail}。`,
        },
      ];
    }

    // 3. First + Last Frame Video
    if (hasLastFrame && imgs.length >= 2) {
      const i1 = imgs[0].token;
      const i2 = imgs[1].token;
      return [
        {
          id: 'fl-smooth',
          label: '首尾自然运镜',
          hint: '从首帧丝滑推拉过渡到尾帧',
          prompt: `从 ${i1} 起始构图自然推镜平滑过渡至 ${i2} 结束画面，主体形态连贯、光影渐变真实，电影级镜头运动。`,
        },
        {
          id: 'fl-orbit',
          label: '环绕转场过渡',
          hint: '带空间感的缓慢环绕切换',
          prompt: `镜头从 ${i1} 开始缓慢环绕移动，自然揭示环境空间并流畅衔接至 ${i2}，无闪烁跳变。`,
        },
      ];
    }

    // 4. Multi-image Video Reference (+ optional Audio)
    if (imgs.length >= 2) {
      const i1 = imgs[0].token;
      const i2 = imgs[1].token;
      const a1 = auds[0]?.token;
      const audioTail = a1 ? `，情绪与节奏贴合 ${a1}` : '';
      return [
        {
          id: 'multi-img-story',
          label: '角色置入场景动起来',
          hint: '图1作主角，图2作场景环境',
          prompt: `让 ${i1} 中的主体自然置身于 ${i2} 的场景环境中，平稳推进镜头，保持外貌服饰与场景光影高度一致${audioTail}。`,
        },
        {
          id: 'multi-img-style',
          label: '主体 + 风格融合动态',
          hint: '保留图1主体，采用图2视觉风格',
          prompt: `保持 ${i1} 的核心主体特征，整体画面采用 ${i2} 的色调与美术风格，镜头缓慢推进并伴随细腻自然动态${audioTail}。`,
        },
      ];
    }

    // 5. Single Image (+ optional Audio) to Video
    if (imgs.length === 1) {
      const i1 = imgs[0].token;
      const a1 = auds[0]?.token;
      const audioTail = a1 ? `，动态节奏配合 ${a1}` : '';
      return [
        {
          id: 'i2v-push',
          label: '电影缓慢推镜',
          hint: '稳健推近主体，自然呼吸感',
          prompt: `基于 ${i1} 画面缓慢平稳推进镜头，主体自然微动，光影柔和流动，保持构图与材质高度一致${audioTail}。`,
        },
        {
          id: 'i2v-orbit',
          label: '环绕镜头',
          hint: '突出立体空间感',
          prompt: `围绕 ${i1} 中的核心主体做缓慢平滑的弧形环绕运镜，背景自然视差流动，电影质感${audioTail}。`,
        },
        {
          id: 'i2v-ambient',
          label: '微风/光影氛围',
          hint: '固定机位细腻环境动态',
          prompt: `保持 ${i1} 构图稳定，画面中微风拂动、云影与光线细腻变化，营造安静沉浸的电影氛围${audioTail}。`,
        },
      ];
    }

    return [];
  }

  // Image Generation Templates
  if (imgs.length >= 2) {
    const i1 = imgs[0].token;
    const i2 = imgs[1].token;
    const i3 = imgs[2]?.token;
    return [
      {
        id: 'img-fuse-scene',
        label: '主体融入场景',
        hint: '把图1主体自然放进图2场景',
        prompt: i3
          ? `将 ${i1} 中的主体自然融入 ${i2} 的场景环境，整体画面采用 ${i3} 的光影色调与艺术风格，透视与阴影真实统一。`
          : `将 ${i1} 中的主体自然放进 ${i2} 的场景环境中，匹配环境光照与阴影透视，电影级写实融合。`,
      },
      {
        id: 'img-style-transfer',
        label: '构图 + 风格迁移',
        hint: '保留图1构图，套用图2画风',
        prompt: `严格保持 ${i1} 的主体姿态与构图布局，整体美术风格、色彩与质感完全参考 ${i2}，细节清晰精致。`,
      },
    ];
  }

  if (imgs.length === 1) {
    const i1 = imgs[0].token;
    if (action === 'turnaround') {
      return [
        {
          id: 'img-turnaround',
          label: '标准三视图',
          hint: '正面 / 侧面 / 背面一致定妆图',
          prompt: `保持 ${i1} 主体的五官、服饰与配色完全一致，生成标准全身三视图（正面、侧面、背面），干净中性灰背景，均匀棚拍光。`,
        },
      ];
    }
    if (action === 'cutout') {
      return [
        {
          id: 'img-cutout',
          label: '干净透明底抠图',
          hint: '保留主体边缘去背景',
          prompt: `完整保留 ${i1} 中的核心主体轮廓、发丝与材质细节，彻底移除背景输出干净透明底 PNG。`,
        },
      ];
    }
    return [
      {
        id: 'img-edit-real',
        label: '写实光影精修',
        hint: '保留原构图，大幅提升材质与电影光影',
        prompt: `严格保留 ${i1} 的构图、透视与主体结构，重绘为电影级写实摄影质感，自然黄金时刻光线与丰富材质细节。`,
      },
      {
        id: 'img-edit-night',
        label: '切换雨夜氛围',
        hint: '同一画面转为电影夜景',
        prompt: `保持 ${i1} 的主体与空间结构不变，将时间与氛围切换为细雨夜景，暖色街灯与湿润路面反光，胶片质感。`,
      },
      {
        id: 'img-edit-angle',
        label: '换电影广角景别',
        hint: '同主体换更有张力的机位',
        prompt: `保持 ${i1} 的主体外观与环境特征一致，改用低角度电影广角仰拍构图，增强画面纵深与戏剧张力。`,
      },
    ];
  }

  return [];
}

/**
 * Translates CoCraft's unified user-facing reference tokens (`@图1`, `@视频1`, `@音频1`,
 * plus variants like `@图片1` / `图1`) into each video/image provider's optimal native prompt syntax.
 * Users only ever learn one consistent `@图1 / @视频1 / @音频1` syntax.
 */
export function translatePromptForProvider(
  prompt: string,
  target: PromptTranslationTarget,
  counts?: { imageCount?: number; videoCount?: number; audioCount?: number },
): string {
  const raw = String(prompt || '').trim();
  if (!raw) return raw;
  const hasAnyRef =
    (counts?.imageCount || 0) + (counts?.videoCount || 0) + (counts?.audioCount || 0) > 0;
  if (!hasAnyRef && !/@(?:图片?|视频|音频)\d+/.test(raw)) return raw;

  if (target === 'dashscope-kling') {
    // Kling v3 Omni native bracket syntax: <<<image_1>>>, <<<video_1>>>, <<<audio_1>>>
    return raw
      .replace(/@?图片?(\d+)/g, '<<<image_$1>>>')
      .replace(/@?视频(\d+)/g, '<<<video_$1>>>')
      .replace(/@?音频(\d+)/g, '<<<audio_$1>>>');
  }

  if (target === 'ark') {
    // Volcengine Ark Seedance 2.0 / 2.5 official Chinese prompt convention (图片1 / 视频1 / 音频1)
    return raw
      .replace(/@?图片?(\d+)/g, '图片$1')
      .replace(/@?视频(\d+)/g, '视频$1')
      .replace(/@?音频(\d+)/g, '音频$1');
  }

  if (target === 'minimax') {
    // MiniMax-H3 multimodal prompt convention
    return raw
      .replace(/@?图片(\d+)/g, '@图$1')
      .replace(/(^|[^\w@])图(\d+)/g, '$1@图$2')
      .replace(/(^|[^\w@])视频(\d+)/g, '$1@视频$2')
      .replace(/(^|[^\w@])音频(\d+)/g, '$1@音频$2');
  }

  if (target === 'dashscope-wan') {
    // DashScope Wan 3.0 / Wan 2.7 R2V clean indexed labels
    return raw
      .replace(/@图片?(\d+)/g, '图$1')
      .replace(/@视频(\d+)/g, '视频$1')
      .replace(/@音频(\d+)/g, '音频$1');
  }

  return raw;
}

/**
 * Matches an active `@` mention query right before `cursorPos` inside a prompt textarea.
 */
export function matchPromptAtTrigger(
  text: string,
  cursorPos: number,
): { start: number; end: number; query: string } | null {
  const safeCursor = Math.max(0, Math.min(text.length, cursorPos));
  const before = text.slice(0, safeCursor);
  const atIdx = before.lastIndexOf('@');
  if (atIdx < 0) return null;
  const fragment = before.slice(atIdx + 1);
  // Stop if whitespace or newline separates the `@` from the cursor
  if (/[\s\n\r,，。;；!！?？]/.test(fragment)) return null;
  // Don't trigger mid-email (latin/digit directly preceding `@`)
  if (atIdx > 0 && /[A-Za-z0-9._-]/.test(before[atIdx - 1])) return null;
  return { start: atIdx, end: safeCursor, query: fragment };
}

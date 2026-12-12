import {matchReferenceSeconds} from '../../core/videoDelivery';
import { MediaCompare } from '../MediaCompare';
import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  AudioLines,
  BookmarkPlus,
  Clapperboard,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { mediaUrl } from '../../composition/Film';
import { isMediaStorageConfigured } from '../../core/mediaStorage';
import { VideoPlan, videoInputProblem } from '../VideoPlan';
import { isMagi, isHappyWan, validateVideoReferences, modelInputCapabilities, recommendModelForInputs } from '../../core/models';
import { buildIndexedPromptRefs, is3DPrevisAsset } from '../../core/promptRefs';
import { PromptMentionBox } from '../PromptMentionBox';
import type {
  Asset,
  CanvasGeneratorAction,
  CanvasGeneratorInput,
  CanvasGeneratorInputSlot,
  CanvasGeneratorNode as GeneratorNodeModel,
  Job,
  Project,
  Settings,
  VaultItem,
} from '../../core/types';
import type { CompositeShot } from '../../core/storyboard';
import type { CanvasPt, PortSide } from '../CanvasWiresLayer';
import type { CanvasGenerationOptions } from './types';

export const GENERATOR_ACTION_META: Record<
  CanvasGeneratorAction,
  { label: string; use: 'image' | 'video' | 'speech'; defaultPrompt: string; costTier?: 'L2' | 'L3' }
> = {
  'text-to-image': { label: 'AI 生图', use: 'image', defaultPrompt: '' },
  'image-edit': { label: '指令改图', use: 'image', defaultPrompt: '保留主体身份与构图，按以下要求局部调整画面：' },
  'multi-ref-image': { label: '多图融合', use: 'image', defaultPrompt: '融合参考图中的主体与风格，生成统一电影关键帧' },
  turnaround: {
    label: '角色三视图',
    use: 'image',
    defaultPrompt: '同一角色的标准三视图定妆设定表（正面、侧面、背面全身），纯色干净背景，服装与五官高度一致',
  },
  cutout: {
    label: '透明底抠图',
    use: 'image',
    defaultPrompt: '完整保留参考图主体边缘与质感，去除全部背景输出干净透明底 PNG',
  },
  'image-to-video': { label: '图生视频', use: 'video', defaultPrompt: '电影级平稳推镜与自然动态，光影连贯', costTier: 'L3' },
  'first-last-video': { label: '首尾帧视频', use: 'video', defaultPrompt: '从首帧自然运镜流畅过渡至尾帧，电影感动态连贯', costTier: 'L3' },
  'ref-video': { label: '参考生视频', use: 'video', defaultPrompt: '保持参考主体外观与美术风格一致，电影感镜头表现', costTier: 'L3' },
  'omni-ref-video': {
    label: '参考生视频',
    use: 'video',
    defaultPrompt: '融合参考画面主体、参考视频运镜节奏与参考音频氛围，生成连贯电影级镜头',
    costTier: 'L3',
  },
  'motion-transfer': { label: '动作迁移', use: 'video', defaultPrompt: '', costTier: 'L3' },
  'character-replace': { label: '视频换人', use: 'video', defaultPrompt: '', costTier: 'L3' },
  'lip-sync': { label: '音频对口型', use: 'video', defaultPrompt: '', costTier: 'L2' },
  tts: { label: 'AI 配音', use: 'speech', defaultPrompt: '' },
};

export const SLOT_LABELS: Record<CanvasGeneratorInputSlot, string> = {
  subject: '主体',
  scene: '场景',
  style: '风格',
  'first-frame': '首帧',
  'last-frame': '尾帧',
  'prompt-text': '文本',
  'motion-video': '动作视频',
  'driver-audio': '驱动语音',
  'ref-video': '参考视频',
  'ref-audio': '参考音频',
  source: '参考',
};

const IMAGE_SLOTS: CanvasGeneratorInputSlot[] = ['subject', 'scene', 'style', 'source'];
const VIDEO_SLOTS: CanvasGeneratorInputSlot[] = ['first-frame', 'last-frame', 'subject', 'style', 'source'];

interface CanvasGeneratorNodeProps {
  node: GeneratorNodeModel;
  pos: CanvasPt;
  project: Project;
  placement: NonNullable<React.ComponentProps<typeof MediaCompare>['placement']>;
  settings?: Settings;
  upstreamEntities: readonly VaultItem[];
  shots: readonly CompositeShot[];
  activeVarByEnt: Record<string, string>;
  previewOrigin: string;
  selected: boolean;
  wireTarget: boolean;
  dimmed: boolean;
  activeJobs: readonly Job[];
  lastFailedJob?: Job;
  inDegree: number;
  outDegree: number;
  onMouseEnter: (nodeKey: string) => void;
  onMouseLeave: (nodeKey: string) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, nodeKey: string, pos: CanvasPt) => void;
  onClick: (e: React.MouseEvent, nodeKey: string) => void;
  onStartWireDrag: (e: React.PointerEvent<HTMLElement>, nodeKey: string, side: PortSide) => void;
  onTraceNode: (nodeKey: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<GeneratorNodeModel>) => void;
  onDeleteNode: (nodeId: string) => void;
  onSaveRecipe?: (node: GeneratorNodeModel) => void;
  onJobsStarted?: (jobs: Job[]) => void;
  onExtractVideoFrame?: (
    assetId: string,
    mode: 'first' | 'last',
    placement?: { x: number; y: number },
  ) => Promise<Asset | undefined>;
  onOpenGeneration: (opts: CanvasGenerationOptions) => void;
  onOpenSettings?: (tab?: string) => void;
  onHighlightInputNode?: (nodeKey: string | null) => void;
}

export const CanvasGeneratorNodeCard = React.memo(function CanvasGeneratorNodeCard({
  node,
  pos,
  project,
  settings,
  upstreamEntities,
  shots,
  activeVarByEnt,
  previewOrigin,
  selected,
  wireTarget,
  dimmed,
  activeJobs,
  lastFailedJob,
  inDegree,
  outDegree,
  onMouseEnter,
  onMouseLeave,
  onPointerDown,
  onClick,
  onStartWireDrag,
  onTraceNode,
  onUpdateNode,
  onDeleteNode,
  onSaveRecipe,
  onJobsStarted,
  onExtractVideoFrame,
  onOpenGeneration,placement,
  onOpenSettings,
  onHighlightInputNode,
}: CanvasGeneratorNodeProps) {
  const [comparing,setComparing]=useState(false);
  const [promptLocal, setPromptLocal] = useState(node.prompt);
  const [submitting, setSubmitting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState('');
  const [dismissedFailedJobId, setDismissedFailedJobId] = useState('');
  const [insertRequest, setInsertRequest] = useState<{ token: string; seq: number } | null>(null);

  React.useEffect(() => {
    setPromptLocal(node.prompt);
  }, [node.prompt]);

  React.useEffect(() => {
    setError('');
    if (lastFailedJob) setDismissedFailedJobId(lastFailedJob.id);
  }, [node.modelId]);

  const nodeKey = `gen:${node.id}`;
  const isRunning = submitting || activeJobs.length > 0;
  const meta = GENERATOR_ACTION_META[node.action] || GENERATOR_ACTION_META['text-to-image'];

  // Resolve upstream inputs to thumbnails, image/video/audio assetIds, and prompt text snippets
  const resolvedInputs = useMemo(() => {
    return node.inputs.map((inp) => {
      let label = inp.nodeKey;
      let imageAssetId: string | undefined;
      let videoAssetId: string | undefined;
      let audioAssetId: string | undefined;
      let textSnippet = '';
      let thumbSrc: string | undefined;
      let is3DPrevis = false;

      if (inp.nodeKey.startsWith('asset:')) {
        const a = project.assets.find((x) => `asset:${x.id}` === inp.nodeKey);
        if (a) {
          label = a.name.replace(/\.[^.]+$/, '').slice(0, 16);
          if (a.kind === 'image') imageAssetId = a.id;
          else if (a.kind === 'video') {
            videoAssetId = a.id;
            is3DPrevis = is3DPrevisAsset(a);
          } else if (a.kind === 'audio') audioAssetId = a.id;
          if (a.thumbnail && !a.offline) thumbSrc = mediaUrl(previewOrigin, a.id, true);
        }
      } else if (inp.nodeKey.startsWith('ent:')) {
        const ent = upstreamEntities.find((x) => `ent:${x.id}` === inp.nodeKey);
        if (ent) {
          label = `@${ent.name}`;
          if (ent.entityKind === 'text') {
            textSnippet = (ent.textContent || ent.description || '').trim();
          } else {
            const vr =
              ent.variants?.find((v) => v.id === (activeVarByEnt[ent.id] || ent.defaultVariantId)) ||
              ent.variants?.[0];
            const aid = vr?.assetId || ent.assetId;
            const img = aid ? project.assets.find((x) => x.id === aid && x.kind === 'image') : undefined;
            if (img) {
              imageAssetId = img.id;
              if (img.thumbnail && !img.offline) thumbSrc = mediaUrl(previewOrigin, img.id, true);
            }
            textSnippet = [ent.promptAnchor, vr?.promptDelta].filter(Boolean).join('，');
          }
        }
      } else if (inp.nodeKey.startsWith('shot:')) {
        const sh = shots.find((s) => `shot:${s.id}` === inp.nodeKey);
        if (sh) {
          label = `镜头 #${sh.index}`;
          const aid = sh.anchorClip.assetId;
          const anchor = aid ? project.assets.find((x) => x.id === aid) : undefined;
          if (anchor?.kind === 'image') {
            imageAssetId = anchor.id;
            if (anchor.thumbnail && !anchor.offline) thumbSrc = mediaUrl(previewOrigin, anchor.id, true);
          } else if (anchor?.kind === 'video') {
            videoAssetId = anchor.id;
            is3DPrevis = is3DPrevisAsset(anchor);
            if (anchor.thumbnail && !anchor.offline) thumbSrc = mediaUrl(previewOrigin, anchor.id, true);
          }
          textSnippet = sh.scriptText || '';
        }
      }
      return { ...inp, label, imageAssetId, videoAssetId, audioAssetId, textSnippet, thumbSrc, is3DPrevis };
    });
  }, [node.inputs, project.assets, upstreamEntities, shots, activeVarByEnt, previewOrigin]);

  const firstFrameInput = resolvedInputs.find((x) => x.slot === 'first-frame' && x.imageAssetId);
  const lastFrameInput = resolvedInputs.find((x) => x.slot === 'last-frame' && x.imageAssetId);
  const motionVideoInput = resolvedInputs.find((x) => x.slot === 'motion-video' && x.videoAssetId) ||
    resolvedInputs.find((x) => Boolean(x.videoAssetId));
  const driverAudioInput = resolvedInputs.find((x) => x.slot === 'driver-audio' && x.audioAssetId) ||
    resolvedInputs.find((x) => Boolean(x.audioAssetId));
  const orderedRefIds = useMemo(() => {
    const out: string[] = [];
    if (firstFrameInput?.imageAssetId) out.push(firstFrameInput.imageAssetId);
    for (const r of resolvedInputs) {
      if (!r.imageAssetId || r.slot === 'last-frame') continue;
      if (!out.includes(r.imageAssetId)) out.push(r.imageAssetId);
    }
    return out;
  }, [resolvedInputs, firstFrameInput]);

  const isAnimateAction = node.action === 'motion-transfer' || node.action === 'character-replace';
  const isLipSyncAction = node.action === 'lip-sync';
  const isOmniRefAction = node.action === 'omni-ref-video';
  const motionVideoAssetId = isAnimateAction ? motionVideoInput?.videoAssetId : undefined;
  const driverAudioAssetId = isLipSyncAction ? driverAudioInput?.audioAssetId : undefined;
  const referenceVideoAssetIds = useMemo(() => {
    if (node.use !== 'video' || isAnimateAction || isLipSyncAction) return [];
    const out: string[] = [];
    for (const r of resolvedInputs) {
      if (r.videoAssetId && !out.includes(r.videoAssetId)) out.push(r.videoAssetId);
    }
    return out;
  }, [node.use, isAnimateAction, isLipSyncAction, resolvedInputs]);
  const referenceAudioAssetIds = useMemo(() => {
    if (node.use !== 'video' || isAnimateAction || isLipSyncAction) return [];
    const out: string[] = [];
    for (const r of resolvedInputs) {
      if (r.audioAssetId && !out.includes(r.audioAssetId)) out.push(r.audioAssetId);
    }
    return out;
  }, [node.use, isAnimateAction, isLipSyncAction, resolvedInputs]);
  const hasMixedMediaRefs = referenceVideoAssetIds.length > 0 || referenceAudioAssetIds.length > 0;
  const lastFrameAssetId =
    node.use === 'video' &&
    !isAnimateAction &&
    !isLipSyncAction &&
    !isOmniRefAction &&
    !hasMixedMediaRefs &&
    lastFrameInput?.imageAssetId &&
    orderedRefIds.length > 0
      ? lastFrameInput.imageAssetId
      : undefined;

  const availableModels = useMemo(
    () => (settings?.models || []).filter((m) => m.capabilities.includes(node.use)),
    [settings?.models, node.use],
  );
  const model = useMemo(() => {
    if (!settings) return undefined;
    return recommendModelForInputs(settings, node.use, {
      projectDefaults: project.modelDefaults,
      preferredModelId: node.modelId,
      refCount: orderedRefIds.length,
      refVideoCount: isOmniRefAction ? Math.max(1, referenceVideoAssetIds.length) : referenceVideoAssetIds.length,
      refAudioCount: referenceAudioAssetIds.length,
      hasLastFrame: Boolean(lastFrameAssetId),
      hasMotionVideo: isAnimateAction,
      motionMode: node.action === 'character-replace' ? 'mix' : node.action === 'motion-transfer' ? 'move' : undefined,
      hasDriverAudio: isLipSyncAction,
      transparentBg: node.action === 'cutout' || node.params?.background === 'transparent',
    });
  }, [
    settings,
    node.use,
    node.modelId,
    node.action,
    node.params?.background,
    project.modelDefaults,
    orderedRefIds.length,
    isOmniRefAction,
    referenceVideoAssetIds.length,
    referenceAudioAssetIds.length,
    lastFrameAssetId,
    isAnimateAction,
    isLipSyncAction,
  ]);

  const provider = settings?.providers.find((p) => p.id === model?.providerId);
  const connected = Boolean(provider && (provider.hasApiKey || !provider.requiresKey));
  const caps = modelInputCapabilities(model);
  const audioEnabled = node.params?.generateAudio ?? Boolean(model?.parameters.generate_audio ?? model?.parameters.audio);
  const videoProblem = node.use==='video' ? videoInputProblem(settings,project,model,referenceVideoAssetIds,referenceAudioAssetIds,node.params) : undefined;
  const fullDuration = model && (isMagi(model.modelId) || isHappyWan(model.modelId)) && caps.durationRange;
  const batchCount = Math.max(1, Math.min(3, node.params?.batchCount || 1));
  const supportsBatch = node.use === 'image' || node.use === 'video';
  const effectiveRuns = supportsBatch ? batchCount : 1;
  const needsTempMediaStorage = Boolean(
    node.use === 'video' &&
      model?.adapter === 'ark-video' && !isMagi(model.modelId) &&
      referenceVideoAssetIds.length > 0 &&
      !isMediaStorageConfigured(settings?.mediaStorage),
  );
  const directUploadAltModel = useMemo(() => {
    if (!needsTempMediaStorage || !settings) return undefined;
    return availableModels.find((m) => {
      if (m.adapter === 'ark-video' && !isMagi(m.modelId)) return false;
      const c = modelInputCapabilities(m);
      if (!c.supportsMixedMediaRefs || (c.maxReferenceVideos ?? 0) < 1) return false;
      const p = settings.providers.find((x) => x.id === m.providerId);
      return Boolean(p && (p.hasApiKey || !p.requiresKey));
    });
  }, [needsTempMediaStorage, settings, availableModels]);

  const buildEffectivePrompt = () => {
    const textParts: string[] = [];
    for (const r of resolvedInputs) {
      if (r.slot === 'prompt-text' && r.textSnippet) textParts.push(r.textSnippet);
      else if (r.slot !== 'prompt-text' && r.textSnippet && !promptLocal.includes(r.label)) {
        textParts.push(`${r.label}（${r.textSnippet}）`);
      }
    }
    const base = promptLocal.trim();
    return Array.from(new Set([...textParts, base].filter(Boolean))).join('，').trim();
  };

  const handleCycleSlot = (inp: (typeof resolvedInputs)[number]) => {
    if (
      inp.slot === 'prompt-text' ||
      inp.slot === 'motion-video' ||
      inp.slot === 'driver-audio' ||
      inp.slot === 'ref-video' ||
      inp.slot === 'ref-audio' ||
      inp.videoAssetId ||
      inp.audioAssetId
    )
      return;
    const ring = node.use === 'video' ? VIDEO_SLOTS : IMAGE_SLOTS;
    const idx = ring.indexOf(inp.slot);
    const nextSlot = ring[(idx + 1) % ring.length];
    const nextInputs = node.inputs.map((x) =>
      x.nodeKey === inp.nodeKey ? { ...x, slot: nextSlot } : x,
    );
    onUpdateNode(node.id, { inputs: nextInputs });
  };

  const handleSwapFirstLast = () => {
    const nextInputs = node.inputs.map((x) => {
      if (x.slot === 'first-frame') return { ...x, slot: 'last-frame' as const };
      if (x.slot === 'last-frame') return { ...x, slot: 'first-frame' as const };
      return x;
    });
    onUpdateNode(node.id, { inputs: nextInputs });
  };

  const handleRemoveInput = (key: string) => {
    onUpdateNode(node.id, { inputs: node.inputs.filter((x) => x.nodeKey !== key) });
  };

  const handleActionChange = (nextAction: CanvasGeneratorAction, plan?: {
    modelId: string; resolution?: string; seconds?: number; aspectRatio?: string; generateAudio?: boolean;
  }) => {
    const nextMeta = GENERATOR_ACTION_META[nextAction];
    let imgIdx = 0;
    const nextInputs: CanvasGeneratorInput[] = node.inputs.map((inp) => {
      const resolved = resolvedInputs.find((r) => r.nodeKey === inp.nodeKey);
      if (inp.slot === 'prompt-text') return inp;
      if (resolved?.videoAssetId) {
        if (nextAction === 'motion-transfer' || nextAction === 'character-replace') {
          return { ...inp, slot: 'motion-video' };
        }
        return { ...inp, slot: nextMeta.use === 'video' ? 'ref-video' : 'source' };
      }
      if (resolved?.audioAssetId) {
        if (nextAction === 'lip-sync') {
          return { ...inp, slot: 'driver-audio' };
        }
        return { ...inp, slot: nextMeta.use === 'video' ? 'ref-audio' : 'source' };
      }
      if (inp.slot === 'motion-video' || inp.slot === 'driver-audio') return inp;
      const curImgIdx = imgIdx++;
      if (nextMeta.use === 'video') {
        if (
          nextAction === 'motion-transfer' ||
          nextAction === 'character-replace' ||
          nextAction === 'lip-sync' ||
          nextAction === 'omni-ref-video'
        ) {
          return { ...inp, slot: 'subject' };
        }
        if (nextAction === 'first-last-video') {
          return { ...inp, slot: curImgIdx === 0 ? 'first-frame' : curImgIdx === 1 ? 'last-frame' : 'subject' };
        }
        if (nextAction === 'image-to-video') {
          return { ...inp, slot: curImgIdx === 0 ? 'first-frame' : 'subject' };
        }
        return { ...inp, slot: 'subject' };
      }
      return { ...inp, slot: inp.slot === 'first-frame' || inp.slot === 'last-frame' ? 'subject' : inp.slot };
    });
    const nextPrompt = promptLocal.trim() ? promptLocal : nextMeta.defaultPrompt;
    setPromptLocal(nextPrompt);
    onUpdateNode(node.id, {
      action: nextAction,
      use: nextMeta.use,
      modelId: plan?.modelId,
      prompt: nextPrompt,
      inputs: nextInputs,
      params: {
        ...(node.params || {}),
        ...(plan ? { resolution:plan.resolution, seconds:plan.seconds, aspectRatio:undefined, generateAudio:undefined } : {}),
        ...(nextAction === 'cutout' ? { background: 'transparent' } : {}),
      },
    });
  };

  const computeOutputPlacement = (slotIndex: number) => {
    const col = Math.floor(slotIndex / 3);
    const row = slotIndex % 3;
    return {
      x: Math.round(pos.x + 356 + col * 290),
      y: Math.round(pos.y + row * 196),
    };
  };

  const handleOpenInDialog = () => {
    const effectivePrompt = buildEffectivePrompt();
    const outIdx = (node.outputAssetIds?.length || 0) + activeJobs.length;
    onOpenGeneration({
      use: node.use,
      modelId: model?.id,
      prompt: effectivePrompt,
      referenceAssetId: orderedRefIds[0],
      referenceAssetIds: orderedRefIds.length ? orderedRefIds : undefined,
      lastFrameAssetId,
      referenceVideoAssetIds,
      referenceAudioAssetIds,
      seconds: node.params?.seconds,
      aspectRatio: node.params?.aspectRatio,
      resolution: node.params?.resolution,
      generateAudio: node.params?.generateAudio,
      canvas: {
        placement: computeOutputPlacement(outIdx),
        sourceNodeKeys: [nodeKey, ...node.inputs.map((i) => i.nodeKey)],
        referenceAssetIds: orderedRefIds.length ? orderedRefIds : undefined,
        referenceVideoAssetIds: referenceVideoAssetIds.length ? referenceVideoAssetIds : undefined,
        referenceAudioAssetIds: referenceAudioAssetIds.length ? referenceAudioAssetIds : undefined,
        lastFrameAssetId,
        promptPreview: effectivePrompt.slice(0, 120),
        use: node.use,
      },
    });
  };

  const handleRun = async () => {
    if (submitting) return;
    if (!connected || !model) {
      if (promptLocal !== node.prompt) onUpdateNode(node.id, {prompt:promptLocal});
      if (onOpenSettings) onOpenSettings('quickstart');
      else handleOpenInDialog();
      return;
    }
    if(videoProblem){setError(videoProblem);return;}
    const promptOptional = Boolean(caps.promptOptional || isAnimateAction || isLipSyncAction);
    const effectivePrompt = buildEffectivePrompt() || (promptOptional ? meta.label : '');
    if (!effectivePrompt && !promptOptional) {
      setError('请先填写画面/镜头描述或连入文本节点');
      return;
    }
    if (isAnimateAction) {
      if (model && !caps.supportsMotionVideo) {
        setError(
          `当前模型「${model.name}」不支持动作迁移；请点击上方「抽首帧转图生视频」或在设置中添加 Wan 2.2 Animate Move`,
        );
        return;
      }
      if (!orderedRefIds.length) {
        setError('请先连入 1 张角色主体图片');
        return;
      }
      if (!motionVideoAssetId) {
        setError('请先连入 1 段动作/原片驱动视频');
        return;
      }
    }
    if (isLipSyncAction) {
      if (!orderedRefIds.length) {
        setError('请先连入 1 张角色人像图片');
        return;
      }
      if (!driverAudioAssetId) {
        setError('请先连入 1 段配音音频');
        return;
      }
    }
    if (node.use === 'video' && hasMixedMediaRefs && model && !caps.supportsMixedMediaRefs) {
      setError(
        `当前模型「${model.name}」不支持多模态参考视频/音频输入；请切换至 MiniMax-H3、Seedance 2.5 或 Wan 3.0`,
      );
      return;
    }
    if (needsTempMediaStorage) {
      setError(
        'Seedance 参考视频要求可访问的 HTTPS 直链。请点上方按钮切换免配置模型、抽首尾帧给 Seedance，或前往「设置 → 素材与存储」开启私有对象存储。',
      );
      return;
    }
    if (node.use === 'video' && ((node.action === 'first-last-video' && !lastFrameAssetId) ||
        (isOmniRefAction && !hasMixedMediaRefs && !orderedRefIds.length))) {
      setError(node.action === 'first-last-video' ? '请连入首帧与尾帧图片' : '请先连入参考素材');
      return;
    }
    if (promptLocal !== node.prompt) {
      onUpdateNode(node.id, { prompt: promptLocal });
    }
    setSubmitting(true);
    setError('');
    setDismissedFailedJobId('');
    try {
      if (node.use === 'video') {
        if (lastFrameInput?.imageAssetId && !lastFrameAssetId) {
          throw new Error('请改用首尾帧过渡模式，或移除尾帧后使用混合参考');
        }
        validateVideoReferences(model, orderedRefIds.length, referenceVideoAssetIds.length,
          referenceAudioAssetIds.length, Boolean(lastFrameInput?.imageAssetId));
      }
      const effectiveRefs = caps.maxReferences > 0 ? orderedRefIds.slice(0, caps.maxReferences) : [];
      const effectiveRefVideos =
        node.use === 'video' && (caps.maxReferenceVideos ?? 0) > 0
          ? referenceVideoAssetIds.slice(0, caps.maxReferenceVideos)
          : [];
      const effectiveRefAudios =
        node.use === 'video' && (caps.maxReferenceAudios ?? 0) > 0
          ? referenceAudioAssetIds.slice(0, caps.maxReferenceAudios)
          : [];
      const hasEffectiveMixed = effectiveRefVideos.length > 0 || effectiveRefAudios.length > 0;
      const effectiveLast =
        node.use === 'video' && caps.supportsLastFrame && effectiveRefs.length > 0 && !hasEffectiveMixed
          ? lastFrameAssetId
          : undefined;
      const runs = effectiveRuns;
      const existingOutCount = (node.outputAssetIds?.length || 0) + activeJobs.length;
      const started: Job[] = [];
      for (let i = 0; i < runs; i++) {
        const placement = computeOutputPlacement(existingOutCount + i);
        const job = await window.cocraft.call<Job>('generation.start', {
          use: node.use,
          modelId: model.id,
          prompt: effectivePrompt,
          referenceAssetId: effectiveRefs[0],
          referenceAssetIds: effectiveRefs.length ? effectiveRefs : undefined,
          referenceVideoAssetIds: effectiveRefVideos.length ? effectiveRefVideos : undefined,
          referenceAudioAssetIds: effectiveRefAudios.length ? effectiveRefAudios : undefined,
          lastFrameAssetId: effectiveLast,
          motionVideoAssetId,
          driverAudioAssetId,
          animateMode: isAnimateAction ? node.params?.animateMode || 'wan-std' : undefined,
          aspectRatio: caps.supportsAspectRatio ? node.params?.aspectRatio || undefined : undefined,
          resolution: caps.supportsResolution ? node.params?.resolution || undefined : undefined,
          seconds: node.use === 'video' && !promptOptional ? node.params?.seconds || undefined : undefined,
          generateAudio: node.use === 'video' && caps.supportsAudioToggle ? node.params?.generateAudio : undefined,
          background:
            node.use === 'image' && caps.supportsTransparentBg
              ? node.action === 'cutout' || node.params?.background === 'transparent'
                ? 'transparent'
                : undefined
              : undefined,
          canvas: {
            placement,
            sourceNodeKeys: [nodeKey],
            referenceAssetIds: effectiveRefs.length ? effectiveRefs : undefined,
            referenceVideoAssetIds: effectiveRefVideos.length ? effectiveRefVideos : undefined,
            referenceAudioAssetIds: effectiveRefAudios.length ? effectiveRefAudios : undefined,
            lastFrameAssetId: effectiveLast,
            motionVideoAssetId,
            driverAudioAssetId,
            promptPreview: effectivePrompt.slice(0, 120),
            use: node.use,
          },
        });
        started.push(job);
      }
      onJobsStarted?.(started);
    } catch (err) {
      setError(
        String(err)
          .replace(/^.*?Error: (?=[^]*$)/, '')
          .replace(/^Error: /, ''),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const indexedPromptRefs = useMemo(() => {
    const items: Array<{
      kind: 'image' | 'video' | 'audio';
      label: string;
      slot?: CanvasGeneratorInputSlot;
      assetId?: string;
      nodeKey?: string;
      thumbSrc?: string;
      is3DPrevis?: boolean;
    }> = [];
    // Keep exact submission index alignment: first-frame -> other images -> last-frame -> videos -> audios
    if (firstFrameInput?.imageAssetId) {
      items.push({
        kind: 'image',
        label: firstFrameInput.label,
        slot: firstFrameInput.slot,
        assetId: firstFrameInput.imageAssetId,
        nodeKey: firstFrameInput.nodeKey,
        thumbSrc: firstFrameInput.thumbSrc,
      });
    }
    for (const r of resolvedInputs) {
      if (r.imageAssetId && r.slot !== 'last-frame') {
        items.push({
          kind: 'image',
          label: r.label,
          slot: r.slot,
          assetId: r.imageAssetId,
          nodeKey: r.nodeKey,
          thumbSrc: r.thumbSrc,
        });
      }
    }
    if (lastFrameInput?.imageAssetId) {
      items.push({
        kind: 'image',
        label: lastFrameInput.label,
        slot: lastFrameInput.slot,
        assetId: lastFrameInput.imageAssetId,
        nodeKey: lastFrameInput.nodeKey,
        thumbSrc: lastFrameInput.thumbSrc,
      });
    }
    for (const r of resolvedInputs) {
      if (r.videoAssetId) {
        items.push({
          kind: 'video',
          label: r.label,
          slot: r.slot,
          assetId: r.videoAssetId,
          nodeKey: r.nodeKey,
          thumbSrc: r.thumbSrc,
          is3DPrevis: r.is3DPrevis,
        });
      }
    }
    for (const r of resolvedInputs) {
      if (r.audioAssetId) {
        items.push({
          kind: 'audio',
          label: r.label,
          slot: r.slot,
          assetId: r.audioAssetId,
          nodeKey: r.nodeKey,
          thumbSrc: r.thumbSrc,
        });
      }
    }
    return buildIndexedPromptRefs(items);
  }, [resolvedInputs, firstFrameInput, lastFrameInput]);

  const refByNodeKey = useMemo(() => {
    const map = new Map<string, (typeof indexedPromptRefs)[number]>();
    for (const ref of indexedPromptRefs) {
      if (ref.nodeKey && !map.has(ref.nodeKey)) map.set(ref.nodeKey, ref);
    }
    return map;
  }, [indexedPromptRefs]);

  const referenceIds = [
    ...(motionVideoAssetId ? [motionVideoAssetId] : []), ...referenceVideoAssetIds,
    ...orderedRefIds, ...(lastFrameAssetId ? [lastFrameAssetId] : []),
  ];
  const outputs = [...(node.outputAssetIds || [])].reverse();
  // Open on the first reference and the newest result, even with multiple input images.
  const comparisonIds = [...new Set([...referenceIds.slice(0, 1), ...outputs, ...referenceIds.slice(1)])];
  const comparison = comparisonIds.flatMap(id=>{
    const asset=project.assets.find(a=>a.id===id);
    if(!asset || (asset.kind!=='video' && asset.kind!=='image'))return [];
    const number=node.outputAssetIds?.indexOf(id) ?? -1;
    const modelName=asset.source?.modelName || asset.videoDelivery?.modelId;
    const prefix=number>=0?'候选 '+(number+1)+(modelName?' · '+modelName:''):'参考';
    return [{id,asset,generated:number>=0,label:prefix+' · '+asset.name.replace(/^视频生成 · /,'')}];
  });
  const primaryVideoForFallback = motionVideoAssetId || referenceVideoAssetIds[0];

  const handleConvertMotionToI2V = async () => {
    if (!primaryVideoForFallback || !onExtractVideoFrame || converting) return;
    setConverting(true);
    setError('');
    try {
      const frameAsset = await onExtractVideoFrame(primaryVideoForFallback, 'first', {
        x: Math.round(pos.x - 280),
        y: Math.round(pos.y),
      });
      if (!frameAsset) return;
      const kept = node.inputs.filter((x) => x.slot !== 'motion-video' && x.slot !== 'ref-video');
      const nextPrompt =
        promptLocal.trim() || '基于 @图1 构图，渲染电影级真实光影与自然平滑运镜';
      setPromptLocal(nextPrompt);
      onUpdateNode(node.id, {
        action: 'image-to-video',
        use: 'video',
        modelId: undefined,
        prompt: nextPrompt,
        inputs: [{ nodeKey: `asset:${frameAsset.id}`, slot: 'first-frame' }, ...kept],
      });
    } finally {
      setConverting(false);
    }
  };

  const handleConvertVideoToFirstLast = async () => {
    if (!primaryVideoForFallback || !onExtractVideoFrame || converting) return;
    setConverting(true);
    setError('');
    try {
      const firstAsset = await onExtractVideoFrame(primaryVideoForFallback, 'first', {
        x: Math.round(pos.x - 280),
        y: Math.round(pos.y - 60),
      });
      const lastAsset = await onExtractVideoFrame(primaryVideoForFallback, 'last', {
        x: Math.round(pos.x - 280),
        y: Math.round(pos.y + 140),
      });
      if (!firstAsset) return;
      const kept = node.inputs.filter((x) => x.slot !== 'motion-video' && x.slot !== 'ref-video');
      const nextInputs: CanvasGeneratorInput[] = [
        { nodeKey: `asset:${firstAsset.id}`, slot: 'first-frame' },
        ...(lastAsset ? [{ nodeKey: `asset:${lastAsset.id}`, slot: 'last-frame' as const }] : []),
        ...kept,
      ];
      const nextPrompt =
        promptLocal.trim() || '从 @图1 首帧自然平滑运镜过渡至 @图2 尾帧，写实电影光影与连贯材质细节';
      setPromptLocal(nextPrompt);
      onUpdateNode(node.id, {
        action: lastAsset ? 'first-last-video' : 'image-to-video',
        use: 'video',
        prompt: nextPrompt,
        inputs: nextInputs,
      });
    } finally {
      setConverting(false);
    }
  };

  const compatNotice = useMemo(() => {
    if (!model) return null;
    if (isAnimateAction && !caps.supportsMotionVideo) {
      return {
        text: `「${model.name}」不支持动作迁移（需在设置中添加 Wan 2.2 Animate Move）。`,
        canConvertToI2V: Boolean(primaryVideoForFallback && onExtractVideoFrame),
        isSeedanceStoragePrompt: false,
      };
    }
    if (node.use === 'video' && hasMixedMediaRefs && !caps.supportsMixedMediaRefs) {
      return {
        text: `「${model.name}」暂不支持视频/音频参考输入；切换 MiniMax-H3 / Seedance 2.5 / Wan 3.0 即可直接视频生视频。`,
        canConvertToI2V: Boolean(primaryVideoForFallback && onExtractVideoFrame),
        isSeedanceStoragePrompt: false,
      };
    }
    if (needsTempMediaStorage) {
      return {
        text: '当前模型（火山方舟）参考视频需 HTTPS 直链，可任选其一：',
        canConvertToI2V: false,
        isSeedanceStoragePrompt: true,
      };
    }
    if (node.action === 'first-last-video' && lastFrameAssetId && !caps.supportsLastFrame) {
      return {
        text: `「${model.name}」仅使用首帧（切换支持首尾帧的模型可启双帧过渡）`,
        canConvertToI2V: false,
        isSeedanceStoragePrompt: false,
      };
    }
    if (node.use === 'image' && orderedRefIds.length > 0 && caps.maxReferences === 0) {
      return {
        text: `「${model.name}」为纯文生图模型，不会读取参考图；建议切换 Qwen-Image 3.0 / Seedream 5.5 / Wan 2.7 Image`,
        canConvertToI2V: false,
        isSeedanceStoragePrompt: false,
      };
    }
    return null;
  }, [
    model,
    isAnimateAction,
    hasMixedMediaRefs,
    needsTempMediaStorage,
    caps.supportsMotionVideo,
    caps.supportsMixedMediaRefs,
    caps.supportsLastFrame,
    caps.maxReferences,
    primaryVideoForFallback,
    onExtractVideoFrame,
    node.action,
    node.use,
    lastFrameAssetId,
    orderedRefIds.length,
  ]);

  const Icon = node.use === 'video' ? Clapperboard : node.use === 'speech' ? AudioLines : ImageIcon;
  const unifiedKindTitle =
    node.use === 'video' ? 'AI 生视频' : node.use === 'speech' ? 'AI 配音' : 'AI 生图';

  return (
    <div
      data-node-id={nodeKey}
      className={`cc-node generator ${node.collapsed ? 'collapsed-pill' : ''} ${selected ? 'selected' : ''} ${wireTarget ? 'wire-target' : ''} ${isRunning ? 'generating' : ''} ${dimmed ? 'trace-dimmed' : ''}`}
      style={{ left: pos.x, top: pos.y }}
      onMouseEnter={() => onMouseEnter(nodeKey)}
      onMouseLeave={() => onMouseLeave(nodeKey)}
      onPointerDown={(e) => onPointerDown(e, nodeKey, pos)}
      onClick={(e) => onClick(e, nodeKey)}
    >
      <button
        type="button"
        className="cc-port in"
        title="拖线连入图片、角色、场景或剧本作为输入"
        aria-label="工坊节点左侧输入端口"
        onPointerDown={(e) => onStartWireDrag(e, nodeKey, 'left')}
      />
      {inDegree > 0 && (
        <button
          type="button"
          className="cc-port-badge in"
          title={`已接入 ${inDegree} 个上游节点，点击溯源完整链路`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onTraceNode(nodeKey);
          }}
        >
          ← {inDegree}
        </button>
      )}

      <div className="cc-node-header cc-gen-header">
        <Icon size={11} />
        <span>
          {unifiedKindTitle}
          {node.outputAssetIds?.length ? ` · 已出 ${node.outputAssetIds.length}` : ''}
        </span>
        {activeJobs.length > 0 && (
          <span
            className="cc-gen-running-pill"
            title={`当前有 ${activeJobs.length} 个云端任务正在渲染，可继续调词或切换模型并发生成`}
          >
            <span className="cc-gen-running-dot" /> {activeJobs.length} 渲染中
          </span>
        )}
        {meta.label !== unifiedKindTitle && (
          <span className="cc-gen-mode-pill">{meta.label}</span>
        )}
        <div className="cc-gen-head-acts" onPointerDown={(e) => e.stopPropagation()}>
          {onSaveRecipe && (
            <button
              type="button"
              title="将当前工坊拓扑、模型与参数存为可复用配方（Recipe）"
              aria-label="存为配方"
              onClick={(e) => {
                e.stopPropagation();
                onSaveRecipe({ ...node, prompt: promptLocal });
              }}
            >
              <BookmarkPlus size={10} />
            </button>
          )}
          <button
            type="button"
            title={node.collapsed ? '展开工坊卡片' : '折叠为配方胶囊'}
            aria-label={node.collapsed ? '展开工坊卡片' : '折叠为配方胶囊'}
            onClick={(e) => {
              e.stopPropagation();
              onUpdateNode(node.id, { collapsed: !node.collapsed });
            }}
          >
            {node.collapsed ? <Maximize2 size={10} /> : <Minimize2 size={10} />}
          </button>
          <button
            type="button"
            title="删除工坊节点（保留已生成资产）"
            aria-label="删除工坊节点"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNode(node.id);
            }}
          >
            <Trash2 size={10} />
          </button>
        </div>
      </div>

      {node.collapsed ? (
        <div className="cc-node-card cc-gen-card collapsed" onClick={(e) => e.stopPropagation()}>
          <div className="cc-gen-pill-row">
            <div className="cc-gen-pill-info" onClick={() => onUpdateNode(node.id, { collapsed: false })}>
              <b>{model?.name || meta.label}</b>
              <small>{promptLocal.slice(0, 26) || '点击展开编辑参数'}</small>
            </div>
            <button
              type="button"
              className="cc-gen-pill-run"
              title="直接按此配方再生成一次"
              disabled={submitting || Boolean(connected && videoProblem)}
              onClick={() => void handleRun()}
            >
              <RotateCw size={11} />
            </button>
          </div>
        </div>
      ) : (
        <div className="cc-node-card cc-gen-card" onPointerDown={(e) => e.stopPropagation()}>
          {/* Action + Model Row */}
          <div className="cc-gen-top-controls">
            <select
              className="cc-gen-select action"
              aria-label="生成模式"
              value={node.action}
              onChange={(e) => handleActionChange(e.target.value as CanvasGeneratorAction)}
            >
              <optgroup label="AI 生图">
                <option value="text-to-image">文生图</option>
                <option value="image-edit">指令改图</option>
                <option value="multi-ref-image">多图参考生图</option>
                <option value="turnaround">角色 / 主体三视图</option>
                <option value="cutout">透明底智能抠图</option>
              </optgroup>
              <optgroup label="AI 生视频">
                <option value="image-to-video">{orderedRefIds.length ? '图生视频' : '文生视频'}</option>
                <option value="first-last-video">首尾帧过渡</option>
                <option value="ref-video">多图参考</option>
                <option value="omni-ref-video">参考生视频</option>
              </optgroup>
              <optgroup label="动作与表演驱动">
                <option value="motion-transfer">动作迁移</option>
                <option value="character-replace">视频换人</option>
                <option value="lip-sync">音频对口型</option>
              </optgroup>
              <optgroup label="AI 配音">
                <option value="tts">语音合成</option>
              </optgroup>
            </select>

            <select
              className="cc-gen-select model"
              aria-label="选择生成模型"
              value={model?.id || ''}
              onChange={(e) => onUpdateNode(node.id, {
                modelId: e.target.value || undefined,
                params: { ...node.params, seconds: referenceVideoAssetIds.length===1
                  ? matchReferenceSeconds(availableModels.find(m=>m.id===e.target.value),
                    project.assets.filter(a=>a.id===referenceVideoAssetIds[0] && is3DPrevisAsset(a))) : undefined, resolution: undefined, aspectRatio: undefined, generateAudio: undefined },
              })}
            >
              {availableModels.length === 0 && <option value="">未配置模型</option>}
              {availableModels.map((m) => {
                const looksMismatched =
                  m.adapter === 'ark-video' && !/magi|seedance|ark|豆包|方舟/i.test(m.name);
                return (
                  <option key={m.id} value={m.id}>
                    {looksMismatched ? `${m.name} (${m.modelId})` : m.name}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Typed Upstream Input Chips with clickable @图1 / @视频1 / @音频1 badges */}
          {resolvedInputs.length > 0 ? (
            <div className="cc-gen-inputs">
              {resolvedInputs.map((inp) => {
                const displaySlot: CanvasGeneratorInputSlot =
                  node.use === 'video' && !isAnimateAction && !isLipSyncAction
                    ? inp.videoAssetId
                      ? 'ref-video'
                      : inp.audioAssetId
                        ? 'ref-audio'
                        : inp.slot
                    : inp.slot;
                const refMeta = refByNodeKey.get(inp.nodeKey);
                return (
                  <span
                    key={inp.nodeKey}
                    className={`cc-gen-input-chip slot-${displaySlot}`}
                    onMouseEnter={() => onHighlightInputNode?.(inp.nodeKey)}
                    onMouseLeave={() => onHighlightInputNode?.(null)}
                  >
                    {inp.thumbSrc && <img src={inp.thumbSrc} alt="" />}
                    {refMeta && (
                      <button
                        type="button"
                        className={`cc-gen-idx-pill kind-${refMeta.kind}`}
                        title={`点击将「${refMeta.token}」插入提示词光标处`}
                        onClick={() =>
                          setInsertRequest((prev) => ({
                            token: refMeta.token,
                            seq: (prev?.seq || 0) + 1,
                          }))
                        }
                      >
                        {refMeta.token}
                      </button>
                    )}
                    <button
                      type="button"
                      className="cc-gen-slot-tag"
                      title={
                        displaySlot === 'ref-video' || displaySlot === 'ref-audio'
                          ? inp.is3DPrevis
                            ? '3D 预演运镜参考视频'
                            : `${SLOT_LABELS[displaySlot]}输入`
                          : '点击切换该连线的用途（主体 / 场景 / 风格 / 首尾帧）'
                      }
                      onClick={() => handleCycleSlot(inp)}
                    >
                      {inp.is3DPrevis ? '3D预演' : SLOT_LABELS[displaySlot]}
                    </button>
                    <span className="cc-gen-inp-name" title={inp.label}>
                      {inp.label}
                    </span>
                    <button
                      type="button"
                      className="cc-gen-inp-del"
                      aria-label={`移除输入 ${inp.label}`}
                      onClick={() => {
                        onHighlightInputNode?.(null);
                        handleRemoveInput(inp.nodeKey);
                      }}
                    >
                      <X size={9} />
                    </button>
                  </span>
                );
              })}
              {node.use === 'video' && !hasMixedMediaRefs && firstFrameInput && lastFrameInput && (
                <button
                  type="button"
                  className="cc-gen-swap-btn"
                  title="互换首帧与尾帧"
                  onClick={handleSwapFirstLast}
                >
                  <ArrowLeftRight size={10} /> 互换首尾
                </button>
              )}
            </div>
          ) : (
            <div className="cc-gen-inputs-empty">可从画布任意图片、视频、音频或文本拖线连入</div>
          )}

          {/* Director @ Mention Prompt Box with smart templates & AI polish */}
          <PromptMentionBox
            use={node.use}
            action={node.action}
            value={promptLocal}
            onChange={(next) => {
              setPromptLocal(next);
              setError('');
            }}
            onCommit={(next) => {
              if (next !== node.prompt) onUpdateNode(node.id, { prompt: next });
            }}
            onRun={() => void handleRun()}
            refs={indexedPromptRefs}
            hasLastFrame={Boolean(lastFrameAssetId)}
            rows={2}
            compact
            ariaLabel="生成节点提示词"
            placeholder={
              node.use === 'speech'
                ? '输入需要朗读的台词，或连入文本卡…'
                : isAnimateAction
                  ? '动作迁移/换人由驱动视频控制，无需填写提示词（可留空）…'
                  : isLipSyncAction
                    ? '口型由驱动音频自动生成，无需填写提示词（可留空）…'
                    : indexedPromptRefs.length > 0
                      ? `输入 @ 引用 ${indexedPromptRefs.map((r) => r.shortLabel).slice(0, 3).join('/')}，或点下方快捷模板（⌘↵ 运行）…`
                      : node.use === 'video'
                        ? '描述镜头动作、运镜与氛围（⌘↵ 直接运行）…'
                        : '描述目标画面、修改要求或美术风格（⌘↵ 直接运行）…'
            }
            insertRequest={insertRequest}
            onHoverRef={onHighlightInputNode}
          />

          {node.use==='video' && settings && model && connected && <VideoPlan
            settings={settings} project={project} model={model} values={node.params} images={orderedRefIds}
            problem={videoProblem} onSeconds={seconds=>onUpdateNode(node.id,{params:{...node.params,seconds}})}
            videos={motionVideoAssetId ? [motionVideoAssetId] : referenceVideoAssetIds}
            audios={driverAudioAssetId ? [driverAudioAssetId] : referenceAudioAssetIds}
            last={lastFrameAssetId} count={effectiveRuns}
            onPlan={isAnimateAction || isLipSyncAction ? undefined : (plan,intent) =>
              handleActionChange(intent==='首尾帧' ? 'first-last-video' : intent==='跟随运镜' ? 'omni-ref-video'
                : intent==='人物一致' ? 'ref-video' : node.action, plan)}
          />}
          {/* Compact Dynamic Param Chips */}
          <div className="cc-gen-params">
            {caps.supportsAspectRatio && (
              <select
                aria-label="画幅比例"
                value={node.params?.aspectRatio || ''}
                onChange={(e) =>
                  onUpdateNode(node.id, {
                    params: { ...(node.params || {}), aspectRatio: e.target.value || undefined },
                  })
                }
              >
                <option value="">默认比例</option>
                {(caps.aspectRatios || ['16:9', '9:16', '1:1', '4:3']).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
            {caps.supportsResolution && caps.resolutions?.length && (
              <select
                aria-label="清晰度"
                value={node.params?.resolution || ''}
                onChange={(e) =>
                  onUpdateNode(node.id, {
                    params: { ...(node.params || {}), resolution: e.target.value || undefined },
                  })
                }
              >
                <option value="">默认画质</option>
                {caps.resolutions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
            {isAnimateAction && (
              <select
                aria-label="动作表演模式"
                value={node.params?.animateMode || 'wan-std'}
                onChange={(e) =>
                  onUpdateNode(node.id, {
                    params: {
                      ...(node.params || {}),
                      animateMode: e.target.value === 'wan-pro' ? 'wan-pro' : 'wan-std',
                    },
                  })
                }
              >
                <option value="wan-std">标准模式 (wan-std)</option>
                <option value="wan-pro">高精模式 (wan-pro)</option>
              </select>
            )}
            {node.use === 'video' && !isAnimateAction && !isLipSyncAction && (
              <select
                aria-label="视频时长"
                value={String(node.params?.seconds || '')}
                onChange={(e) =>
                  onUpdateNode(node.id, {
                    params: {
                      ...(node.params || {}),
                      seconds: e.target.value ? Number(e.target.value) : undefined,
                    },
                  })
                }
              >
                <option value="">默认时长</option>
                {fullDuration && <option value="-1">智能时长</option>}
                {(fullDuration
                  ? Array.from({ length: fullDuration[1] - fullDuration[0] + 1 }, (_, i) => i + fullDuration[0])
                  : [5, 6, 8, 10]
                ).map((seconds) => <option key={seconds} value={seconds}>{seconds}s</option>)}
              </select>
            )}
            {node.use === 'video' && caps.supportsAudioToggle && (
              <button
                type="button"
                className={`cc-gen-toggle ${audioEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateNode(node.id, {
                    params: { ...(node.params || {}), generateAudio: !audioEnabled },
                  })
                }
              >
                伴音
              </button>
            )}
            {node.use === 'image' && caps.supportsTransparentBg && (
              <button
                type="button"
                className={`cc-gen-toggle ${node.action === 'cutout' || node.params?.background === 'transparent' ? 'on' : ''}`}
                onClick={() =>
                  onUpdateNode(node.id, {
                    params: {
                      ...(node.params || {}),
                      background: node.params?.background === 'transparent' ? 'auto' : 'transparent',
                    },
                  })
                }
              >
                透明底
              </button>
            )}
            {supportsBatch && (
              <div
                className="cc-gen-batch"
                role="group"
                aria-label={node.use === 'video' ? '并发生成条数' : '批量张数'}
                title={node.use === 'video' ? '一次并发生成多条视频候选（默认 ×1）' : '一次并发生成多张图片候选'}
              >
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={batchCount === n ? 'active' : ''}
                    onClick={() =>
                      onUpdateNode(node.id, { params: { ...(node.params || {}), batchCount: n } })
                    }
                  >
                    ×{n}
                  </button>
                ))}
              </div>
            )}
          </div>

          {compatNotice && (
            <div className="cc-gen-compat-hint">
              <span>{compatNotice.text}</span>
              {(compatNotice.canConvertToI2V || compatNotice.isSeedanceStoragePrompt) && (
                <div className="cc-gen-compat-acts">
                  {compatNotice.canConvertToI2V && (
                    <button
                      type="button"
                      className="cc-gen-compat-btn"
                      disabled={converting}
                      onClick={() => void handleConvertMotionToI2V()}
                    >
                      {converting ? '抽帧中…' : '抽首帧转图生视频'}
                    </button>
                  )}
                  {compatNotice.isSeedanceStoragePrompt && (
                    <>
                      {directUploadAltModel && (
                        <button
                          type="button"
                          className="cc-gen-compat-btn"
                          title="无需对象存储，本地视频直接上传至该模型"
                          onClick={() => {
                            setError('');
                            onUpdateNode(node.id, { modelId: directUploadAltModel.id });
                          }}
                        >
                          切 {directUploadAltModel.name.split(/[·（(]/)[0].trim()}
                        </button>
                      )}
                      {primaryVideoForFallback && onExtractVideoFrame && (
                        <button
                          type="button"
                          className="cc-gen-compat-btn secondary"
                          title="自动抽取视频首尾帧，免对象存储直接用当前模型生成"
                          disabled={converting}
                          onClick={() => void handleConvertVideoToFirstLast()}
                        >
                          {converting ? '抽帧中…' : '转首尾帧'}
                        </button>
                      )}
                      {onOpenSettings && (
                        <button
                          type="button"
                          className="cc-gen-compat-btn secondary"
                          title="打开「设置 → 素材与存储」配置 TOS / OSS / COS / R2 / GCS"
                          onClick={() => onOpenSettings('assets')}
                        >
                          配对象存储
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {(() => {
            const matchesCurrentModel =
              !lastFailedJob?.remote?.modelId ||
              !model ||
              lastFailedJob.remote.modelId === model.id;
            const asyncErr =
              !submitting &&
              !compatNotice?.isSeedanceStoragePrompt &&
              lastFailedJob &&
              matchesCurrentModel &&
              lastFailedJob.id !== dismissedFailedJobId
                ? lastFailedJob.error || '生成任务失败，请在右上角「后台作业」查看详情'
                : '';
            const rawErr = error || asyncErr;
            if (!rawErr) return null;
            const compactErr = rawErr.replace(/\s*Request id:\s*[a-zA-Z0-9_-]+\.?/gi, '').trim();
            return (
              <div className="cc-gen-err" role="alert" title={rawErr}>
                <span>{compactErr}</span>
                <button
                  type="button"
                  className="cc-gen-err-close"
                  aria-label="关闭错误提示"
                  onClick={() => {
                    setError('');
                    if (lastFailedJob) setDismissedFailedJobId(lastFailedJob.id);
                  }}
                >
                  <X size={10} />
                </button>
              </div>
            );
          })()}

          {/* Footer Run Bar */}
          {comparing && comparison.some(c=>c.generated) && <MediaCompare placement={placement} title={comparison.length>1?'对比画面':'生成结果'} items={comparison}
            origin={previewOrigin} onClose={()=>setComparing(false)}/>}
          <div className="cc-gen-foot">
            {comparison.some(c=>c.generated) &&
              <button className="cc-gen-studio-link" type="button" onClick={()=>setComparing(true)}>{comparison.length>1?'对比画面':'查看结果'}</button>}
            <button
              type="button"
              className="cc-gen-studio-link"
              title="在完整素材工作室弹窗中展开全部高级参数"
              onClick={handleOpenInDialog}
            >
              <SlidersHorizontal size={10} /> 高级
            </button>
            <button
              type="button"
              className="cc-gen-run-btn"
              disabled={submitting || Boolean(connected && videoProblem)}
              title={
                activeJobs.length > 0
                  ? '无需等待当前渲染完成，可改提示词或切模型后直接发起下一轮并发生成'
                  : undefined
              }
              onClick={() => void handleRun()}
            >
              {submitting ? (
                <>
                  <Sparkles size={11} /> 提交中…
                </>
              ) : !connected ? (
                <>
                  <SlidersHorizontal size={11} /> 选择/配置模型
                </>
              ) : activeJobs.length > 0 || (node.outputAssetIds?.length || 0) > 0 ? (
                <>
                  <Plus size={11} /> 再生成{effectiveRuns > 1 ? ` ×${effectiveRuns}` : ''}
                </>
              ) : (
                <>
                  <Play size={10} /> 原地生成{effectiveRuns > 1 ? ` ×${effectiveRuns}` : ''}
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className="cc-port out"
        title="拖线继续下游加工"
        aria-label="工坊节点右侧输出端口"
        onPointerDown={(e) => onStartWireDrag(e, nodeKey, 'right')}
      />
      {outDegree > 0 && (
        <button
          type="button"
          className="cc-port-badge out"
          title={`已产出 ${outDegree} 个下游节点，点击溯源完整链路`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onTraceNode(nodeKey);
          }}
        >
          {outDegree} →
        </button>
      )}
    </div>
  );
});

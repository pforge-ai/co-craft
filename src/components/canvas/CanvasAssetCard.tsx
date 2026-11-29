import React, { useEffect, useState } from 'react';
import {
  AudioLines,
  Box,
  Camera,
  Check,
  ChevronDown,
  Clapperboard,
  Eye,
  EyeOff,
  FileText,
  Film,
  GitBranch,
  Image as ImageIcon,
  MoreHorizontal,
  Plus,
  RotateCw,
  Scissors,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import { mediaUrl } from '../../composition/Film';
import { inferDefaultAudioAttachMode, newClip, uid } from '../../core/project';
import {
  buildIndexedPromptRefs,
  is3DPrevisAsset,
  suggestDirectorPromptTemplates,
} from '../../core/promptRefs';
import type { SpatialSceneMode } from '../../core/spatialStage';
import type { CompositeShot } from '../../core/storyboard';
import { ROLE_LABELS } from '../../core/taxonomy';
import type {
  Asset,
  AssetRole,
  CanvasGeneratorAction,
  CanvasGeneratorInput,
  Clip,
  ClipTake,
  EditOperation,
  Sequence,
} from '../../core/types';
import { formatAssetCardMeta, formatCanvasDisplayName } from '../../lib/canvasLayout';
import { AudioWaveformPlayer } from '../AudioWaveformPlayer';
import type { CanvasPt as Pt, PortSide } from '../CanvasWiresLayer';
import type { SpatialDirectorTarget } from '../SpatialDirectorStudio';
import type { ForkSourceTarget } from './CanvasForkPopover';
import type { CanvasGenerationOptions } from './types';

export const QUICK_ASSET_ROLES: { id: AssetRole; label: string }[] = [
  { id: 'character', label: '角色' },
  { id: 'environment', label: '场景' },
  { id: 'product', label: '道具 / 主体' },
  { id: 'visual-style', label: '风格参考' },
];

function formatSourceModelBadge(asset: Asset): string | null {
  if (asset.kind !== 'image' && asset.kind !== 'video') return null;
  if (is3DPrevisAsset(asset)) return null;
  const raw = String(asset.source?.modelName || asset.source?.modelId || '').trim();
  if (!raw) return null;
  const short = raw.split(/[·|（(]/)[0].trim();
  if (!short) return null;
  return short.length > 18 ? `${short.slice(0, 17)}…` : short;
}

export interface CanvasAssetCardProps {
  asset: Asset;
  nodeKey: string;
  pos: Pt;
  selected: boolean;
  isPrimarySelected: boolean;
  isWireTarget: boolean;
  isDimmed: boolean;
  justCompleted: boolean;
  deg?: { inCount: number; outCount: number };
  sequence: Sequence;
  shots: CompositeShot[];
  previewOrigin: string;
  deriveMenuOpen: boolean;
  roleMenuOpen: boolean;
  onHoverChange: (hovered: boolean) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onClick: (e: React.MouseEvent) => void;
  onStartWireDrag: (e: React.PointerEvent<HTMLElement>, side: PortSide) => void;
  onToggleTrace: () => void;
  onToggleDeriveMenu: () => void;
  onToggleRoleMenu: () => void;
  onCloseRoleMenu: () => void;
  onOpenForkPopover: (source: ForkSourceTarget) => void;
  onUpgradeToSubject: (asset: Asset) => void;
  onOpenQuickLook: () => void;
  onHideFromCanvas: () => void;
  onDeleteFromProject: () => void;
  onEdit: (name: string, ops: EditOperation[]) => Promise<void>;
  onOpenGeneration: (opts: CanvasGenerationOptions) => void;
  onPublishToLibrary: (payload: { assetId: string }) => Promise<void>;
  onSpawnGeneratorNode: (opts: {
    use: 'image' | 'video' | 'speech';
    action: CanvasGeneratorAction;
    inputs: CanvasGeneratorInput[];
    prompt?: string;
    placement: Pt;
  }) => Promise<void>;
  onCreateSpatialStageFromAssets: (
    assetIds: string[],
    sceneType: SpatialSceneMode,
    placement: Pt,
  ) => Promise<void>;
  onTrimAudioSilence?: (assetId: string, placement?: Pt) => Promise<void>;
  onNormalizeAudio?: (assetId: string, placement?: Pt) => Promise<void>;
  onExtractVideoFrame?: (assetId: string, mode: 'first' | 'last', placement?: Pt) => Promise<Asset | undefined>;
  onDetachVideoAudio?: (assetId: string, placement?: Pt) => Promise<void>;
  onVisionDescribeAsset?: (assetId: string, placement?: Pt) => Promise<void>;
  onOpenSpatialDirector?: (target: SpatialDirectorTarget) => void;
}

type AssetSubMenu = null | 'primary' | 'secondary';

export function CanvasAssetCard({
  asset: a,
  nodeKey,
  pos,
  selected,
  isPrimarySelected,
  isWireTarget,
  isDimmed,
  justCompleted,
  deg,
  sequence,
  shots,
  previewOrigin,
  deriveMenuOpen,
  roleMenuOpen,
  onHoverChange,
  onPointerDown,
  onClick,
  onStartWireDrag,
  onToggleTrace,
  onToggleDeriveMenu,
  onToggleRoleMenu,
  onCloseRoleMenu,
  onOpenForkPopover,
  onUpgradeToSubject,
  onOpenQuickLook,
  onHideFromCanvas,
  onDeleteFromProject,
  onEdit,
  onOpenGeneration,
  onPublishToLibrary,
  onSpawnGeneratorNode,
  onCreateSpatialStageFromAssets,
  onTrimAudioSilence,
  onNormalizeAudio,
  onExtractVideoFrame,
  onDetachVideoAudio,
  onVisionDescribeAsset,
  onOpenSpatialDirector,
}: CanvasAssetCardProps) {
  const [localMenu, setLocalMenu] = useState<AssetSubMenu>(null);

  useEffect(() => {
    if (!isPrimarySelected) setLocalMenu(null);
  }, [isPrimarySelected]);

  const activeMenu: AssetSubMenu = deriveMenuOpen
    ? 'primary'
    : roleMenuOpen
      ? 'secondary'
      : localMenu;

  const closeAllMenus = () => {
    setLocalMenu(null);
    if (deriveMenuOpen) onToggleDeriveMenu();
    if (roleMenuOpen) onCloseRoleMenu();
  };

  const toggleMenu = (which: 'primary' | 'secondary') => {
    if (which === 'primary') {
      if (roleMenuOpen) onCloseRoleMenu();
      setLocalMenu((prev) => (prev === 'primary' || deriveMenuOpen ? null : 'primary'));
      if (deriveMenuOpen) onToggleDeriveMenu();
    } else {
      if (deriveMenuOpen) onToggleDeriveMenu();
      setLocalMenu((prev) => (prev === 'secondary' || roleMenuOpen ? null : 'secondary'));
      if (roleMenuOpen) onCloseRoleMenu();
    }
  };

  const isAudio = a.kind === 'audio';
  const isVideo = a.kind === 'video';
  const is3DPrevis = isVideo && is3DPrevisAsset(a);
  const explicitRole = a.role;
  const hasAiSource = Boolean(a.source && (a.source.prompt || a.source.modelId));
  const kindLabel = isAudio ? '音频' : isVideo ? '视频' : a.kind === 'model-3d' ? '三维模型' : '图片';
  const tail = sequence.clips.length ? Math.max(...sequence.clips.map((c) => c.start + c.duration)) : 0;

  const spawnVideoFromThisVideo = () => {
    closeAllMenus();
    const refs = buildIndexedPromptRefs([
      {
        kind: 'video',
        label: formatCanvasDisplayName(a.name, true),
        slot: 'ref-video',
        assetId: a.id,
        nodeKey,
        is3DPrevis,
      },
    ]);
    const starter = suggestDirectorPromptTemplates({
      use: 'video',
      action: 'omni-ref-video',
      refs,
    })[0]?.prompt;
    void onSpawnGeneratorNode({
      use: 'video',
      action: 'omni-ref-video',
      inputs: [{ nodeKey, slot: 'ref-video' }],
      prompt: starter || '',
      placement: { x: pos.x + 306, y: pos.y },
    });
  };

  const spawnVideoFromThisImage = () => {
    closeAllMenus();
    const refs = buildIndexedPromptRefs([
      {
        kind: 'image',
        label: formatCanvasDisplayName(a.name, true),
        slot: 'first-frame',
        assetId: a.id,
        nodeKey,
      },
    ]);
    const starter = suggestDirectorPromptTemplates({
      use: 'video',
      action: 'image-to-video',
      refs,
    })[0]?.prompt;
    void onSpawnGeneratorNode({
      use: 'video',
      action: 'image-to-video',
      inputs: [{ nodeKey, slot: 'first-frame' }],
      prompt: starter || '',
      placement: { x: pos.x + 306, y: pos.y },
    });
  };

  const parentShotRef =
    a.kind === 'image' || a.kind === 'video'
      ? a.derivedFrom?.find((d) => d.vaultItemId?.startsWith('shot:'))
      : undefined;
  const targetShot = parentShotRef
    ? shots.find((s) => `shot:${s.id}` === parentShotRef.vaultItemId && !s.locked)
    : undefined;

  return (
    <div
      data-node-id={nodeKey}
      className={`cc-node asset ${a.kind} ${selected ? 'selected' : ''} ${isWireTarget ? 'wire-target' : ''} ${isDimmed ? 'trace-dimmed' : ''}`}
      style={{ left: pos.x, top: pos.y }}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {isPrimarySelected && (
        <div
          className="cc-node-toolbar"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          {isAudio ? (
            <>
              <button
                type="button"
                className="cc-tb-primary"
                title="以此音频为参考或驱动语音，新建 AI 生视频节点"
                onClick={() => toggleMenu('primary')}
              >
                <Clapperboard size={11} /> 生视频 <ChevronDown size={10} />
              </button>
              <button
                type="button"
                title="音频剪辑处理、响度与字幕转录"
                onClick={() => toggleMenu('secondary')}
              >
                <AudioLines size={11} /> 工具 <ChevronDown size={10} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const audioEnd = sequence.clips
                    .filter((c) => c.track === 'audio')
                    .reduce((m, c) => Math.max(m, c.start + c.duration), 0);
                  const dur = Math.max(1, Math.floor(a.duration * sequence.fps));
                  const c: Clip = {
                    ...newClip('audio', audioEnd, a.id),
                    name: a.name,
                    duration: dur,
                    audioAttachMode: inferDefaultAudioAttachMode(a, dur, sequence.fps),
                  };
                  void onEdit(`铺入音频「${a.name}」`, [
                    { type: 'addClip', sequenceId: sequence.id, clip: c },
                  ]);
                }}
              >
                <Plus size={11} /> 铺入音轨
              </button>
            </>
          ) : isVideo ? (
            <>
              <button
                type="button"
                className="cc-tb-primary"
                title={
                  is3DPrevis
                    ? '用此 3D 预演视频的运镜与构图直接生成写实电影视频（支持再拖入参考图/音频）'
                    : '参考此视频生成新视频、动作迁移或视频换人'
                }
                onClick={() => toggleMenu('primary')}
              >
                <Clapperboard size={11} /> 生视频 <ChevronDown size={10} />
              </button>
              <button
                type="button"
                title="从视频中抽取首尾帧、分离音轨、反推提示词或转录字幕"
                onClick={() => toggleMenu('secondary')}
              >
                <Scissors size={11} /> 提取 <ChevronDown size={10} />
              </button>
              {targetShot && (
                <button
                  type="button"
                  title={`将此视频直接采纳为镜头 #${targetShot.index} 的当前激活候选画面`}
                  onClick={() => {
                    const nextNum = (targetShot.anchorClip.takes?.length || 1) + 1;
                    const take: ClipTake = {
                      id: uid('take'),
                      label: `T${nextNum} · ${formatCanvasDisplayName(a.name, true).slice(0, 14)}`,
                      kind: 'video',
                      sourceIn: 0,
                      assetId: a.id,
                      props: { fit: 'cover', opacity: 1, scale: 1 },
                      createdAt: new Date().toISOString(),
                    };
                    void onEdit(`采纳「${a.name}」至镜头 #${targetShot.index}`, [
                      {
                        type: 'addClipTake',
                        sequenceId: sequence.id,
                        clipId: targetShot.anchorClip.id,
                        take,
                        activate: true,
                      },
                    ]);
                  }}
                >
                  <Check size={11} /> 采纳至镜头 #{targetShot.index}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const c: Clip = {
                    ...newClip('video', tail, a.id),
                    name: a.name,
                    duration: Math.max(15, Math.floor((a.duration || 5) * sequence.fps)),
                  };
                  void onEdit(`加入分镜「${a.name}」`, [
                    { type: 'addClip', sequenceId: sequence.id, clip: c },
                  ]);
                }}
              >
                <Plus size={11} /> 分镜
              </button>
            </>
          ) : a.kind === 'image' ? (
            <>
              <button
                type="button"
                className="cc-tb-primary"
                title="基于此图改图、生成多组变体、三视图或透明底抠图"
                onClick={() => toggleMenu('primary')}
              >
                <Sparkles size={11} /> 生图 <ChevronDown size={10} />
              </button>
              <button
                type="button"
                title="以此图新建 AI 生视频节点（支持在节点内继续拖入更多图、3D 视频或音频）"
                onClick={spawnVideoFromThisImage}
              >
                <Clapperboard size={11} /> 生视频
              </button>
              {hasAiSource && (
                <button
                  type="button"
                  title="还原该图原始提示词、模型与上游参考图，原地微调再抽一次"
                  onClick={() => {
                    closeAllMenus();
                    const srcRefIds = Array.isArray(a.source?.referenceAssetIds)
                      ? (a.source?.referenceAssetIds as string[])
                      : typeof a.source?.referenceAssetId === 'string'
                        ? [a.source.referenceAssetId]
                        : [];
                    const inputs: CanvasGeneratorInput[] =
                      srcRefIds.length > 0
                        ? srcRefIds.map((rid) => ({ nodeKey: `asset:${rid}`, slot: 'subject' }))
                        : [{ nodeKey, slot: 'subject' }];
                    void onSpawnGeneratorNode({
                      use: 'image',
                      action: srcRefIds.length >= 2 ? 'multi-ref-image' : 'image-edit',
                      inputs,
                      prompt: String(a.source?.prompt || ''),
                      placement: { x: pos.x + 306, y: pos.y },
                    });
                  }}
                >
                  <RotateCw size={11} /> 再抽
                </button>
              )}
              {targetShot && (
                <button
                  type="button"
                  title={`将此图直接采纳为镜头 #${targetShot.index} 的当前激活候选画面`}
                  onClick={() => {
                    const nextNum = (targetShot.anchorClip.takes?.length || 1) + 1;
                    const take: ClipTake = {
                      id: uid('take'),
                      label: `T${nextNum} · ${formatCanvasDisplayName(a.name, true).slice(0, 14)}`,
                      kind: 'image',
                      sourceIn: 0,
                      assetId: a.id,
                      props: { fit: 'cover', opacity: 1, scale: 1 },
                      createdAt: new Date().toISOString(),
                    };
                    void onEdit(`采纳「${a.name}」至镜头 #${targetShot.index}`, [
                      {
                        type: 'addClipTake',
                        sequenceId: sequence.id,
                        clipId: targetShot.anchorClip.id,
                        take,
                        activate: true,
                      },
                    ]);
                  }}
                >
                  <Check size={11} /> 采纳至镜头 #{targetShot.index}
                </button>
              )}
              <button
                type="button"
                title="反推提示词、标记素材用途、2.5D 立体景深与 3D 贴屏"
                onClick={() => toggleMenu('secondary')}
              >
                <MoreHorizontal size={11} /> 更多
              </button>
              <button
                type="button"
                onClick={() => {
                  const c: Clip = {
                    ...newClip('image', tail, a.id),
                    name: a.name,
                    duration: Math.max(15, Math.floor(5 * sequence.fps)),
                  };
                  void onEdit(`加入分镜「${a.name}」`, [
                    { type: 'addClip', sequenceId: sequence.id, clip: c },
                  ]);
                }}
              >
                <Plus size={11} /> 分镜
              </button>
            </>
          ) : (
            <>
              {a.kind === 'model-3d' && onOpenSpatialDirector && (
                <button
                  type="button"
                  className="cc-tb-primary"
                  title="进入独立全屏「3D 导演棚」预览此 3D 模型/空间世界并运镜录片"
                  onClick={() => onOpenSpatialDirector({ kind: 'asset', assetId: a.id })}
                >
                  <Box size={11} /> 导演棚
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const c: Clip = {
                    ...newClip('shape', tail, a.id),
                    name: a.name,
                    duration: Math.max(15, Math.floor((a.duration || 5) * sequence.fps)),
                  };
                  void onEdit(`加入分镜「${a.name}」`, [
                    { type: 'addClip', sequenceId: sequence.id, clip: c },
                  ]);
                }}
              >
                <Plus size={11} /> 分镜
              </button>
            </>
          )}
          <button
            type="button"
            title="快速大图预览 / 播放 (Space)"
            aria-label={`预览 ${a.name}`}
            onClick={onOpenQuickLook}
          >
            <Eye size={11} />
          </button>
          <button
            type="button"
            title="发布至跨项目个人库"
            onClick={() => void onPublishToLibrary({ assetId: a.id })}
          >
            ↑个人库
          </button>
          <button
            type="button"
            title="移出画布（不删除工程文件，随时可恢复）"
            aria-label={`将 ${a.name} 移出画布`}
            onClick={onHideFromCanvas}
          >
            <EyeOff size={11} />
          </button>
          <button
            type="button"
            title="从工程删除素材（支持 ⌘Z 撤销；已锁定镜头受保护）"
            aria-label={`删除素材 ${a.name}`}
            onClick={onDeleteFromProject}
          >
            <Trash2 size={11} />
          </button>
        </div>
      )}

      {/* ── VIDEO MENUS: 生视频 / 提取 ── */}
      {isPrimarySelected && isVideo && activeMenu === 'primary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">{is3DPrevis ? '3D 预演转成片' : '基于此视频生成'}</div>
          <button type="button" onClick={spawnVideoFromThisVideo}>
            <span className="cc-menu-item-label">
              <Sparkles size={12} /> {is3DPrevis ? '参考运镜生写实视频' : '参考此视频生视频'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'video',
                action: 'motion-transfer',
                inputs: [{ nodeKey, slot: 'motion-video' }],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Film size={12} /> 动作迁移（驱动人物）
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'video',
                action: 'character-replace',
                inputs: [{ nodeKey, slot: 'motion-video' }],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <UserCheck size={12} /> 视频换人（保留场景）
            </span>
          </button>
        </div>
      )}

      {isPrimarySelected && isVideo && activeMenu === 'secondary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">画面与音轨提取</div>
          {onExtractVideoFrame && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onExtractVideoFrame(a.id, 'first', { x: pos.x + 300, y: pos.y });
              }}
            >
              <span className="cc-menu-item-label">
                <ImageIcon size={12} /> 抽取首帧图片
              </span>
            </button>
          )}
          {onExtractVideoFrame && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onExtractVideoFrame(a.id, 'last', { x: pos.x + 300, y: pos.y + 186 });
              }}
            >
              <span className="cc-menu-item-label">
                <Camera size={12} /> 抽取尾帧图片
              </span>
            </button>
          )}
          {onDetachVideoAudio && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onDetachVideoAudio(a.id, { x: pos.x + 300, y: pos.y + 186 });
              }}
            >
              <span className="cc-menu-item-label">
                <AudioLines size={12} /> 提取独立音轨
              </span>
            </button>
          )}
          <div className="cc-menu-divider" />
          <div className="cc-menu-group">内容识别</div>
          {onVisionDescribeAsset && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onVisionDescribeAsset(a.id, { x: pos.x + 300, y: pos.y - 160 });
              }}
            >
              <span className="cc-menu-item-label">
                <Wand2 size={12} /> 反推画面提示词
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onOpenGeneration({ use: 'transcription', assetId: a.id });
            }}
          >
            <span className="cc-menu-item-label">
              <FileText size={12} /> 转录人声字幕
            </span>
          </button>
        </div>
      )}

      {/* ── AUDIO MENUS: 生视频 / 工具 ── */}
      {isPrimarySelected && isAudio && activeMenu === 'primary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">以此音频驱动视频</div>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'video',
                action: 'omni-ref-video',
                inputs: [{ nodeKey, slot: 'ref-audio' }],
                prompt: '配合 @音频1 的节奏与情绪氛围，生成电影级动态画面',
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Sparkles size={12} /> 作为参考音频生视频
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'video',
                action: 'lip-sync',
                inputs: [{ nodeKey, slot: 'driver-audio' }],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <AudioLines size={12} /> 音频驱动对口型
            </span>
          </button>
        </div>
      )}

      {isPrimarySelected && isAudio && activeMenu === 'secondary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">音频处理</div>
          {onTrimAudioSilence && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onTrimAudioSilence(a.id, { x: pos.x + 300, y: pos.y });
              }}
            >
              <span className="cc-menu-item-label">
                <Scissors size={12} /> 自动去除静音气口
              </span>
            </button>
          )}
          {onNormalizeAudio && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onNormalizeAudio(a.id, { x: pos.x + 300, y: pos.y + 108 });
              }}
            >
              <span className="cc-menu-item-label">
                <AudioLines size={12} /> 响度标准化 (-14 LUFS)
              </span>
            </button>
          )}
          <div className="cc-menu-divider" />
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onOpenGeneration({ use: 'transcription', assetId: a.id });
            }}
          >
            <span className="cc-menu-item-label">
              <FileText size={12} /> 转录字幕
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onOpenGeneration({ use: 'speech', prompt: a.name });
            }}
          >
            <span className="cc-menu-item-label">
              <Sparkles size={12} /> AI 重新配音
            </span>
          </button>
        </div>
      )}

      {/* ── IMAGE MENUS: 生图 / 更多 ── */}
      {isPrimarySelected && a.kind === 'image' && activeMenu === 'primary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">以此图生成新图</div>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'image',
                action: 'image-edit',
                inputs: [
                  {
                    nodeKey,
                    slot:
                      explicitRole === 'environment'
                        ? 'scene'
                        : explicitRole === 'visual-style'
                          ? 'style'
                          : 'subject',
                  },
                ],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Wand2 size={12} /> 指令改图 / 重绘风格
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onOpenForkPopover({
                label: formatCanvasDisplayName(a.name, true),
                basePrompt: String(a.source?.prompt || a.name.replace(/\.[^.]+$/, '')),
                refAssetIds: [a.id],
                sourceNodeKeys: [nodeKey],
                anchorPos: pos,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <GitBranch size={12} /> 生成多组变体比稿
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'image',
                action: 'turnaround',
                inputs: [{ nodeKey, slot: 'subject' }],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <UserCheck size={12} /> 角色 / 主体三视图
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onSpawnGeneratorNode({
                use: 'image',
                action: 'cutout',
                inputs: [{ nodeKey, slot: 'subject' }],
                placement: { x: pos.x + 306, y: pos.y },
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Sparkles size={12} /> 透明底智能抠图
            </span>
          </button>
        </div>
      )}

      {isPrimarySelected && a.kind === 'image' && activeMenu === 'secondary' && (
        <div
          className="cc-popover cc-tap-menu cc-inline-subpop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cc-menu-group">画面理解与用途</div>
          {onVisionDescribeAsset && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                void onVisionDescribeAsset(a.id, { x: pos.x + 306, y: pos.y });
              }}
            >
              <span className="cc-menu-item-label">
                <Wand2 size={12} /> 反推画面提示词
              </span>
            </button>
          )}
          <div className="cc-menu-role-pills" role="group" aria-label="标记素材用途">
            {QUICK_ASSET_ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                className={explicitRole === r.id ? 'active' : ''}
                onClick={() => {
                  closeAllMenus();
                  void onEdit(`标记「${a.name}」为${r.label}`, [
                    {
                      type: 'updateAssetMeta',
                      assetId: a.id,
                      changes: { role: explicitRole === r.id ? null : r.id },
                    },
                  ]);
                }}
              >
                <Tag size={10} /> {r.label.split(' ')[0]}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onUpgradeToSubject(a);
            }}
          >
            <span className="cc-menu-item-label">
              <GitBranch size={12} /> 升级为多状态设定集…
            </span>
          </button>
          <div className="cc-menu-divider" />
          <div className="cc-menu-group">立体与三维舞台</div>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onCreateSpatialStageFromAssets([a.id], 'parallax-25d', { x: pos.x + 306, y: pos.y });
            }}
          >
            <span className="cc-menu-item-label">
              <Box size={12} /> 转为 2.5D 立体景深
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              void onCreateSpatialStageFromAssets([a.id], 'device-showcase', {
                x: pos.x + 306,
                y: pos.y + 42,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Box size={12} /> 装入 3D 设备屏幕
            </span>
          </button>
        </div>
      )}

      <button
        type="button"
        className="cc-port in"
        title="拖出或接收参考连线"
        aria-label={`${a.name} 左侧连线端口`}
        onPointerDown={(e) => onStartWireDrag(e, 'left')}
      />
      {deg && deg.inCount > 0 && (
        <button
          type="button"
          className="cc-port-badge in"
          title={`有 ${deg.inCount} 个上游关联，点击溯源完整链路`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleTrace();
          }}
        >
          ← {deg.inCount}
        </button>
      )}

      <div className="cc-node-header">
        {isAudio ? (
          <AudioLines size={11} />
        ) : isVideo ? (
          <Film size={11} />
        ) : a.kind === 'model-3d' ? (
          <Box size={11} />
        ) : (
          <ImageIcon size={11} />
        )}
        <span title={a.name}>
          {kindLabel} · {formatCanvasDisplayName(a.name, true)}
        </span>
        {is3DPrevis ? (
          <span className="cc-role-badge previs-3d" title="由 3D 导演棚录制的预演视频，可直接作为运镜/构图参考生视频">
            3D 预演
          </span>
        ) : (
          explicitRole && (
            <button
              type="button"
              className="cc-role-badge"
              title="点击修改素材用途"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (a.kind === 'image') toggleMenu('secondary');
              }}
            >
              {ROLE_LABELS[explicitRole].slice(0, 2)}
            </button>
          )
        )}
        <small>{formatAssetCardMeta(a)}</small>
      </div>

      <div
        className={`cc-node-card asset-card ${justCompleted ? 'cc-just-completed' : ''}`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenQuickLook();
        }}
      >
        {isAudio ? (
          <div className="cc-audio-card-body">
            <AudioWaveformPlayer
              id={a.id}
              name={a.name}
              url={mediaUrl(previewOrigin, a.id)}
              duration={a.duration}
              waveform={a.waveform}
            />
          </div>
        ) : a.thumbnail ? (
          <div className="cc-node-preview">
            <img src={mediaUrl(previewOrigin, a.id, true)} alt={a.name} draggable={false} />
            {(() => {
              const badge = formatSourceModelBadge(a);
              if (!badge) return null;
              return (
                <span
                  className="cc-model-source-badge"
                  title={`生成模型：${a.source?.modelName || a.source?.modelId}${a.source?.provider ? `（${a.source.provider}）` : ''}`}
                >
                  {badge}
                </span>
              );
            })()}
            {a.qualityScore && (
              <span
                className={`cc-quality-badge ${a.qualityScore.recommended ? 'recommended' : a.qualityScore.issues?.length ? 'has-issue' : ''}`}
                title={
                  a.qualityScore.issues?.length
                    ? `${a.qualityScore.provider} 评分 ${a.qualityScore.score} · ${a.qualityScore.issues.join('、')}`
                    : `${a.qualityScore.provider} 评分 ${a.qualityScore.score}${a.qualityScore.recommended ? '（推荐最佳候选）' : ''}`
                }
              >
                {a.qualityScore.recommended ? `★ 推荐 ${a.qualityScore.score}` : `${a.qualityScore.score}`}
              </span>
            )}
          </div>
        ) : (
          <div className="cc-node-placeholder">
            {a.kind === 'model-3d' ? <Box size={22} /> : <ImageIcon size={22} />}
            <small>{kindLabel}资产</small>
          </div>
        )}
      </div>

      <button
        type="button"
        className="cc-port out"
        title="拖出连线连接下游生成节点"
        aria-label={`从 ${a.name} 拖线`}
        onPointerDown={(e) => onStartWireDrag(e, 'right')}
      />
      {deg && deg.outCount > 0 && (
        <button
          type="button"
          className="cc-port-badge out"
          title={`已关联 ${deg.outCount} 个下游节点，点击溯源完整链路`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleTrace();
          }}
        >
          {deg.outCount} →
        </button>
      )}
    </div>
  );
}

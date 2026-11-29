import React from 'react';
import {
  AudioLines,
  Box,
  Camera,
  Clapperboard,
  Film,
  Scissors,
  Sparkles,
  UserCheck,
  Wand2,
} from 'lucide-react';
import {
  buildIndexedPromptRefs,
  is3DPrevisAsset,
  suggestDirectorPromptTemplates,
} from '../../core/promptRefs';
import { scriptOutlineToShotOperations, type CompositeShot } from '../../core/storyboard';
import type {
  CanvasGeneratorAction,
  CanvasGeneratorInput,
  ChatContextRef,
  EditOperation,
  Project,
  Sequence,
  VaultItem,
} from '../../core/types';
import { formatCanvasDisplayName } from '../../lib/canvasLayout';
import type { CanvasPt } from '../CanvasWiresLayer';

export interface CanvasDropMenuState {
  sourceKey: string;
  worldX: number;
  worldY: number;
  screenX: number;
  screenY: number;
}

interface CanvasDropMenuProps {
  dropMenu: CanvasDropMenuState;
  project: Project;
  sequence: Sequence;
  upstreamEntities: readonly VaultItem[];
  shots: readonly CompositeShot[];
  activeVarByEnt: Record<string, string>;
  textDrafts: Record<string, string>;
  onClose: () => void;
  onCollectRefs: (keys: string[]) => ChatContextRef[];
  onSpawnGeneratorNode: (opts: {
    use: 'image' | 'video' | 'speech';
    action: CanvasGeneratorAction;
    inputs: CanvasGeneratorInput[];
    prompt?: string;
    placement: CanvasPt;
  }) => void;
  onAppendShot: (fromItem?: VaultItem) => void;
  onAppendToTimeline: (keys: string[]) => void;
  onBakeSpatialToAiVideo?: (sourceKey: string, placement: CanvasPt) => void;
  onCapturePairToAiVideo?: (sourceKey: string, placement: CanvasPt) => void;
  onCaptureRefToAiImage?: (sourceKey: string, placement: CanvasPt) => void;
  onSpawnSpatialMultiCam?: (sourceKey: string) => void;
  onEdit: (name: string, ops: EditOperation[]) => Promise<void>;
}

export const CanvasDropMenu = React.memo(function CanvasDropMenu({
  dropMenu,
  project,
  sequence,
  upstreamEntities,
  shots,
  activeVarByEnt,
  textDrafts,
  onClose,
  onCollectRefs,
  onSpawnGeneratorNode,
  onAppendShot,
  onAppendToTimeline,
  onBakeSpatialToAiVideo,
  onCapturePairToAiVideo,
  onCaptureRefToAiImage,
  onSpawnSpatialMultiCam,
  onEdit,
}: CanvasDropMenuProps) {
  const sk = dropMenu.sourceKey;
  const srcEnt = sk.startsWith('ent:')
    ? upstreamEntities.find((e) => `ent:${e.id}` === sk)
    : undefined;
  const srcAsset = sk.startsWith('asset:')
    ? project.assets.find((a) => `asset:${a.id}` === sk)
    : undefined;
  const srcShot = sk.startsWith('shot:')
    ? shots.find((s) => `shot:${s.id}` === sk)
    : undefined;
  const srcComp = sk.startsWith('comp:')
    ? project.components.find((c) => `comp:${c.id}` === sk)
    : undefined;

  const isTextNode = srcEnt?.entityKind === 'text';
  const isVideoAsset = srcAsset?.kind === 'video';
  const isAudioAsset = srcAsset?.kind === 'audio';
  const is3DVideo = isVideoAsset && is3DPrevisAsset(srcAsset);
  const isCodeSource = Boolean(srcComp || srcShot?.anchorClip.kind === 'code');
  const isSpatialStageSource = Boolean(
    srcEnt?.rig?.presetId === 'spatial-stage' ||
      srcEnt?.rig?.presetId === 'teardown-3d' ||
      srcAsset?.kind === 'model-3d' ||
      srcShot?.anchorClip.props?.presetId === 'spatial-stage' ||
      srcShot?.anchorClip.props?.presetId === 'teardown-3d',
  );
  const isSpatialSource = isSpatialStageSource || isCodeSource;
  const rawText = isTextNode && srcEnt ? (textDrafts[srcEnt.id] ?? srcEnt.textContent ?? '').trim() : '';

  const hasImageRef = Boolean(
    srcAsset?.kind === 'image' ||
      (srcShot?.anchorClip.assetId &&
        project.assets.find((a) => a.id === srcShot.anchorClip.assetId)?.kind === 'image') ||
      (srcEnt && (srcEnt.variants?.some((v) => v.assetId) || srcEnt.assetId || activeVarByEnt[srcEnt.id])),
  );

  const refs = onCollectRefs([sk]);
  const promptBase = rawText || srcEnt?.promptAnchor || srcShot?.scriptText || refs[0]?.label || '';
  const placement = { x: Math.round(dropMenu.worldX), y: Math.round(dropMenu.worldY) };

  const defaultImgSlot = (): CanvasGeneratorInput['slot'] => {
    if (isTextNode) return 'prompt-text';
    const role = srcAsset?.role || srcEnt?.role;
    if (role === 'environment' || role === 'backdrop') return 'scene';
    if (role === 'visual-style') return 'style';
    return 'subject';
  };

  const spawnVideoRefFromSource = () => {
    onClose();
    if (isVideoAsset && srcAsset) {
      const idxRefs = buildIndexedPromptRefs([
        {
          kind: 'video',
          label: formatCanvasDisplayName(srcAsset.name, true),
          slot: 'ref-video',
          assetId: srcAsset.id,
          nodeKey: sk,
          is3DPrevis: is3DVideo,
        },
      ]);
      const starter = suggestDirectorPromptTemplates({
        use: 'video',
        action: 'omni-ref-video',
        refs: idxRefs,
      })[0]?.prompt;
      onSpawnGeneratorNode({
        use: 'video',
        action: 'omni-ref-video',
        inputs: [{ nodeKey: sk, slot: 'ref-video' }],
        prompt: starter || '',
        placement,
      });
      return;
    }
    if (isAudioAsset) {
      onSpawnGeneratorNode({
        use: 'video',
        action: 'omni-ref-video',
        inputs: [{ nodeKey: sk, slot: 'ref-audio' }],
        prompt: '配合 @音频1 的情绪节奏与氛围，生成电影级动态视频',
        placement,
      });
      return;
    }
    onSpawnGeneratorNode({
      use: 'video',
      action: hasImageRef ? 'image-to-video' : 'ref-video',
      inputs: [{ nodeKey: sk, slot: isTextNode ? 'prompt-text' : 'first-frame' }],
      prompt: isTextNode ? rawText : undefined,
      placement,
    });
  };

  return (
    <div
      className="cc-popover cc-tap-menu cc-drop-create"
      style={{ left: dropMenu.screenX, top: dropMenu.screenY }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="cc-menu-group">
        {isSpatialSource
          ? '3D 导演棚 → 拍摄与生成'
          : isVideoAsset
            ? is3DVideo
              ? '3D 预演视频 → AI 生成'
              : '基于此视频生成'
            : isAudioAsset
              ? '基于此音频生成'
              : '创建下游生成节点'}
      </div>

      {isSpatialSource && (
        <>
          {onBakeSpatialToAiVideo && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onBakeSpatialToAiVideo(sk, placement);
              }}
            >
              <span className="cc-menu-item-label">
                <Clapperboard size={13} /> 录 3D 预演视频 → 参考生视频
              </span>
            </button>
          )}
          {onCapturePairToAiVideo && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCapturePairToAiVideo(sk, placement);
              }}
            >
              <span className="cc-menu-item-label">
                <Box size={13} /> {isCodeSource ? '拍开场/收尾两帧 → 首尾帧生视频' : 'A机→B机双拍 → 首尾帧生视频'}
              </span>
            </button>
          )}
          {onCaptureRefToAiImage && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCaptureRefToAiImage(sk, placement);
              }}
            >
              <span className="cc-menu-item-label">
                <Camera size={13} /> {isCodeSource ? '拍当前 3D 帧 → AI 写实重绘' : '拍当前机位+深度图 → AI 重绘'}
              </span>
            </button>
          )}
          {isSpatialStageSource && onSpawnSpatialMultiCam && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSpawnSpatialMultiCam(sk);
              }}
            >
              <span className="cc-menu-item-label">
                <Film size={13} /> 一键派生 A/B/C 三机位分镜组
              </span>
            </button>
          )}
          <div className="cc-menu-divider" />
        </>
      )}

      {isTextNode && (
        <>
          <button
            type="button"
            onClick={async () => {
              onClose();
              if (!srcEnt || !rawText) return;
              const ops = scriptOutlineToShotOperations(
                sequence,
                rawText,
                {
                  entityId: srcEnt.id,
                  version: srcEnt.version,
                },
                upstreamEntities,
              );
              if (ops.length) await onEdit(`从「${srcEnt.name}」拆解分镜`, ops);
            }}
          >
            <span className="cc-menu-item-label">
              <Clapperboard size={13} /> 按行拆解为分镜序列
            </span>
            <kbd>S</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSpawnGeneratorNode({
                use: 'speech',
                action: 'tts',
                inputs: [{ nodeKey: sk, slot: 'prompt-text' }],
                prompt: rawText || srcEnt?.name || '',
                placement,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <AudioLines size={13} /> AI 配音
            </span>
            <kbd>A</kbd>
          </button>
        </>
      )}

      {/* Video source -> direct V2V, motion transfer, character replace */}
      {isVideoAsset && (
        <>
          <button type="button" onClick={spawnVideoRefFromSource}>
            <span className="cc-menu-item-label">
              <Sparkles size={13} /> {is3DVideo ? '参考运镜生写实视频' : '参考此视频生视频'}
            </span>
            <kbd>V</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSpawnGeneratorNode({
                use: 'video',
                action: 'motion-transfer',
                inputs: [{ nodeKey: sk, slot: 'motion-video' }],
                placement,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Clapperboard size={13} /> 动作迁移（驱动人物）
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSpawnGeneratorNode({
                use: 'video',
                action: 'character-replace',
                inputs: [{ nodeKey: sk, slot: 'motion-video' }],
                placement,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <UserCheck size={13} /> 视频换人（保留场景）
            </span>
          </button>
        </>
      )}

      {/* Audio source -> reference audio video / lip sync */}
      {isAudioAsset && (
        <>
          <button type="button" onClick={spawnVideoRefFromSource}>
            <span className="cc-menu-item-label">
              <Sparkles size={13} /> 参考此音频生视频
            </span>
            <kbd>V</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSpawnGeneratorNode({
                use: 'video',
                action: 'lip-sync',
                inputs: [{ nodeKey: sk, slot: 'driver-audio' }],
                placement,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <AudioLines size={13} /> 音频驱动对口型
            </span>
          </button>
        </>
      )}

      {/* Image / Entity / Text -> AI Image & AI Video */}
      {!isVideoAsset && !isAudioAsset && (
        <>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSpawnGeneratorNode({
                use: 'image',
                action: hasImageRef ? 'image-edit' : 'text-to-image',
                inputs: [{ nodeKey: sk, slot: defaultImgSlot() }],
                prompt: hasImageRef ? '' : promptBase,
                placement,
              });
            }}
          >
            <span className="cc-menu-item-label">
              <Sparkles size={13} /> {hasImageRef ? 'AI 改图 / 生图' : 'AI 文生图'}
            </span>
            <kbd>G</kbd>
          </button>
          <button type="button" onClick={spawnVideoRefFromSource}>
            <span className="cc-menu-item-label">
              <Clapperboard size={13} /> {hasImageRef ? 'AI 图生视频' : 'AI 生成视频'}
            </span>
            <kbd>V</kbd>
          </button>
          {hasImageRef && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSpawnGeneratorNode({
                    use: 'image',
                    action: 'turnaround',
                    inputs: [{ nodeKey: sk, slot: 'subject' }],
                    placement,
                  });
                }}
              >
                <span className="cc-menu-item-label">
                  <UserCheck size={13} /> 角色 / 主体三视图
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSpawnGeneratorNode({
                    use: 'image',
                    action: 'cutout',
                    inputs: [{ nodeKey: sk, slot: 'subject' }],
                    placement,
                  });
                }}
              >
                <span className="cc-menu-item-label">
                  <Wand2 size={13} /> 透明底智能抠图
                </span>
              </button>
            </>
          )}
        </>
      )}

      <div className="cc-menu-divider" />

      <button
        type="button"
        onClick={() => {
          onClose();
          onAppendShot(srcEnt);
        }}
      >
        <span className="cc-menu-item-label">
          <Film size={13} /> 派生至新分镜镜头
        </span>
        <kbd>N</kbd>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          onAppendToTimeline([sk]);
        }}
      >
        <span className="cc-menu-item-label">
          <Scissors size={13} /> 直接放入时间线
        </span>
      </button>
    </div>
  );
});

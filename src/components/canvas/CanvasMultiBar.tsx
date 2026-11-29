import React from 'react';
import {
  AtSign,
  AudioLines,
  BookmarkPlus,
  Box,
  Clapperboard,
  EyeOff,
  Film,
  Group,
  Link2,
  Package,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CanvasGeneratorAction,
  CanvasGeneratorInput,
  ChatContextRef,
  Clip,
} from '../../core/types';
import {
  buildIndexedPromptRefs,
  suggestDirectorPromptTemplates,
} from '../../core/promptRefs';
import type { CompositeShot } from '../../core/storyboard';
import type { CanvasPt } from '../CanvasWiresLayer';
import type { CanvasMultiSelectionSummary } from './types';

interface CanvasMultiBarProps {
  selectedNodeIds: string[];
  visualSelection: CanvasMultiSelectionSummary;
  shots: readonly CompositeShot[];
  canAddToChat: boolean;
  canSaveClipsAsAsset: boolean;
  onCollectRefs: (keys: string[]) => ChatContextRef[];
  onAddRefsToChat?: (refs: ChatContextRef[], openDrawer?: boolean) => void;
  onSpawnGeneratorNode: (opts: {
    use: 'image' | 'video' | 'speech';
    action: CanvasGeneratorAction;
    inputs: CanvasGeneratorInput[];
    prompt?: string;
    placement: CanvasPt;
  }) => void;
  onBridgeTwoVideos?: (videoAId: string, videoBId: string, placement: CanvasPt) => void;
  onCombineVisualAudio?: (visualAssetId: string, audioAssetId: string) => void;
  onCreateSpatial25D?: (imageAssetIds: string[], placement: CanvasPt) => void;
  onTriageAssets?: (assetIds: string[]) => void;
  onAutoTagAssets?: (assetIds: string[]) => void;
  onCreateGroup: (keys: string[]) => void;
  onPackNodes: (keys: string[]) => void;
  onLinkNodes: (keys: string[]) => void;
  onAppendToTimeline: (keys: string[]) => void;
  onHideNodes: (keys: string[]) => void;
  onDeleteNodes?: (keys: string[]) => void;
  onSaveClipsAsAsset?: (clips: Clip[]) => void;
  onClearSelection: () => void;
}

export const CanvasMultiBar = React.memo(function CanvasMultiBar({
  selectedNodeIds,
  visualSelection,
  shots,
  canAddToChat,
  canSaveClipsAsAsset,
  onCollectRefs,
  onAddRefsToChat,
  onSpawnGeneratorNode,
  onBridgeTwoVideos,
  onCombineVisualAudio,
  onCreateSpatial25D,
  onTriageAssets,
  onAutoTagAssets,
  onCreateGroup,
  onPackNodes,
  onLinkNodes,
  onAppendToTimeline,
  onHideNodes,
  onDeleteNodes,
  onSaveClipsAsAsset,
  onClearSelection,
}: CanvasMultiBarProps) {
  if (selectedNodeIds.length < 2) return null;

  const {
    imageAssetIds,
    videoAssetIds,
    videoNodeKeys,
    audioAssetIds,
    audioNodeKeys,
    visualAssetIds,
    textNodeKeys,
    textSnippets,
    labels,
    sourceNodeKeys,
    anchorPlacement,
  } = visualSelection;
  const imgCount = imageAssetIds.length;
  const textInputs: CanvasGeneratorInput[] = textNodeKeys.map((k) => ({ nodeKey: k, slot: 'prompt-text' }));
  const textJoined = textSnippets.join('，').slice(0, 220);

  const canImgTextCombo = imgCount === 1 && textNodeKeys.length >= 1;
  const canFirstLastVideo = imgCount === 2;
  const canMultiRefImage = imgCount >= 2;
  const canMultiRefVideo = imgCount >= 3;
  const canOmniRefVideo =
    (videoNodeKeys.length > 0 || audioNodeKeys.length > 0) &&
    imgCount + videoNodeKeys.length + audioNodeKeys.length >= 2;
  const canMotionAnimate = imgCount === 1 && videoNodeKeys.length === 1;
  const canLipSync = imgCount === 1 && audioNodeKeys.length === 1;
  const canBridgeTwoVideos = videoAssetIds.length === 2 && Boolean(onBridgeTwoVideos);
  const canCombineVisualAudio =
    visualAssetIds.length === 1 && audioAssetIds.length === 1 && Boolean(onCombineVisualAudio);
  const allSelectedAssetIds = Array.from(new Set([...imageAssetIds, ...videoAssetIds, ...audioAssetIds]));
  const canSpatial25D = imgCount >= 2 && imgCount <= 4 && Boolean(onCreateSpatial25D);
  const canTriageImages = imgCount >= 2 && Boolean(onTriageAssets);
  const canAutoTag = allSelectedAssetIds.length >= 1 && Boolean(onAutoTagAssets);
  const hasAnyAiOrCombo =
    canImgTextCombo ||
    canFirstLastVideo ||
    canMultiRefImage ||
    canOmniRefVideo ||
    canMotionAnimate ||
    canLipSync ||
    canBridgeTwoVideos ||
    canCombineVisualAudio ||
    canSpatial25D ||
    canTriageImages ||
    canAutoTag;

  return (
    <div
      className="cc-multi-bar"
      role="toolbar"
      aria-label="画布多选操作"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="cc-multi-count">已选 {selectedNodeIds.length} 项</span>
      <span className="cc-tb-sep" />

      {canImgTextCombo && (
        <>
          <button
            type="button"
            className="cc-multi-ai"
            title="将所选图片与脚本文本连入 AI 生图节点"
            onClick={() =>
              onSpawnGeneratorNode({
                use: 'image',
                action: 'image-edit',
                inputs: [{ nodeKey: sourceNodeKeys[0], slot: 'subject' }, ...textInputs],
                prompt: textJoined,
                placement: anchorPlacement,
              })
            }
          >
            <Sparkles size={11} /> AI 改图
          </button>
          <button
            type="button"
            className="cc-multi-ai"
            title="将所选图片作首帧、脚本文本作运镜提示，建 AI 生视频节点"
            onClick={() =>
              onSpawnGeneratorNode({
                use: 'video',
                action: 'image-to-video',
                inputs: [{ nodeKey: sourceNodeKeys[0], slot: 'first-frame' }, ...textInputs],
                prompt: textJoined,
                placement: anchorPlacement,
              })
            }
          >
            <Clapperboard size={11} /> AI 生视频
          </button>
        </>
      )}

      {canFirstLastVideo && (
        <button
          type="button"
          className="cc-multi-ai"
          title="以左图为首帧、右图为尾帧创建 AI 生视频节点（支持一键互换首尾）"
          onClick={() => {
            const refs = buildIndexedPromptRefs(
              sourceNodeKeys.slice(0, 2).map((k, idx) => ({
                kind: 'image' as const,
                label: labels[idx] || `图${idx + 1}`,
                slot: idx === 0 ? ('first-frame' as const) : ('last-frame' as const),
                nodeKey: k,
              })),
            );
            const starter = suggestDirectorPromptTemplates({
              use: 'video',
              action: 'first-last-video',
              refs,
              hasLastFrame: true,
            })[0]?.prompt;
            onSpawnGeneratorNode({
              use: 'video',
              action: 'first-last-video',
              inputs: [
                { nodeKey: sourceNodeKeys[0], slot: 'first-frame' },
                { nodeKey: sourceNodeKeys[1], slot: 'last-frame' },
                ...textInputs,
              ],
              prompt: textJoined || starter || '',
              placement: anchorPlacement,
            });
          }}
        >
          <Clapperboard size={11} /> 首尾帧生视频
        </button>
      )}

      {canMultiRefImage && (
        <button
          type="button"
          className="cc-multi-ai"
          title={`以所选 ${Math.min(imgCount, 6)} 张图作为参考创建 AI 生图节点（支持 @图1/@图2 精准指代）`}
          onClick={() => {
            const refs = buildIndexedPromptRefs(
              sourceNodeKeys.slice(0, 6).map((k, idx) => ({
                kind: 'image' as const,
                label: labels[idx] || `图${idx + 1}`,
                nodeKey: k,
              })),
            );
            const starter = suggestDirectorPromptTemplates({
              use: 'image',
              action: 'multi-ref-image',
              refs,
            })[0]?.prompt;
            onSpawnGeneratorNode({
              use: 'image',
              action: 'multi-ref-image',
              inputs: [
                ...sourceNodeKeys.slice(0, 6).map((k, idx) => ({
                  nodeKey: k,
                  slot: (idx === 0 ? 'subject' : idx === 1 ? 'scene' : 'style') as
                    | 'subject'
                    | 'scene'
                    | 'style',
                })),
                ...textInputs,
              ],
              prompt: textJoined || starter || '',
              placement: anchorPlacement,
            });
          }}
        >
          <Sparkles size={11} /> 多图生图
        </button>
      )}

      {canMultiRefVideo && !canOmniRefVideo && (
        <button
          type="button"
          className="cc-multi-ai"
          title={`以所选 ${Math.min(imgCount, 4)} 张参考图创建 AI 生视频节点（支持 @图1/@图2 指代）`}
          onClick={() => {
            const refs = buildIndexedPromptRefs(
              sourceNodeKeys.slice(0, 4).map((k, idx) => ({
                kind: 'image' as const,
                label: labels[idx] || `图${idx + 1}`,
                nodeKey: k,
              })),
            );
            const starter = suggestDirectorPromptTemplates({
              use: 'video',
              action: 'ref-video',
              refs,
            })[0]?.prompt;
            onSpawnGeneratorNode({
              use: 'video',
              action: 'ref-video',
              inputs: [
                ...sourceNodeKeys.slice(0, 4).map((k) => ({ nodeKey: k, slot: 'subject' as const })),
                ...textInputs,
              ],
              prompt: textJoined || starter || '',
              placement: anchorPlacement,
            });
          }}
        >
          <Clapperboard size={11} /> AI 生视频
        </button>
      )}

      {canOmniRefVideo && (
        <button
          type="button"
          className="cc-multi-ai"
          title="将所选图片、参考视频与参考音频统一连入 AI 生视频节点（支持 @图1/@视频1/@音频1 精准编写提示词）"
          onClick={() => {
            const refs = buildIndexedPromptRefs([
              ...sourceNodeKeys.slice(0, 9).map((k, idx) => ({
                kind: 'image' as const,
                label: labels[idx] || `图${idx + 1}`,
                nodeKey: k,
              })),
              ...videoNodeKeys.slice(0, 3).map((k, idx) => ({
                kind: 'video' as const,
                label: `视频${idx + 1}`,
                nodeKey: k,
              })),
              ...audioNodeKeys.slice(0, 3).map((k, idx) => ({
                kind: 'audio' as const,
                label: `音频${idx + 1}`,
                nodeKey: k,
              })),
            ]);
            const starter = suggestDirectorPromptTemplates({
              use: 'video',
              action: 'omni-ref-video',
              refs,
            })[0]?.prompt;
            onSpawnGeneratorNode({
              use: 'video',
              action: 'omni-ref-video',
              inputs: [
                ...sourceNodeKeys.slice(0, 9).map((k) => ({ nodeKey: k, slot: 'subject' as const })),
                ...videoNodeKeys.slice(0, 3).map((k) => ({ nodeKey: k, slot: 'ref-video' as const })),
                ...audioNodeKeys.slice(0, 3).map((k) => ({ nodeKey: k, slot: 'ref-audio' as const })),
                ...textInputs,
              ],
              prompt: textJoined || starter || '',
              placement: anchorPlacement,
            });
          }}
        >
          <Sparkles size={11} /> AI 生视频
        </button>
      )}

      {canMotionAnimate && (
        <>
          <button
            type="button"
            className="cc-multi-ai"
            title="用所选视频的动作驱动角色图生成动态视频"
            onClick={() =>
              onSpawnGeneratorNode({
                use: 'video',
                action: 'motion-transfer',
                inputs: [
                  { nodeKey: sourceNodeKeys[0], slot: 'subject' },
                  { nodeKey: videoNodeKeys[0], slot: 'motion-video' },
                  ...textInputs,
                ],
                prompt: textJoined,
                placement: anchorPlacement,
              })
            }
          >
            <Clapperboard size={11} /> 动作迁移
          </button>
          <button
            type="button"
            className="cc-multi-ai"
            title="保留原视频场景与光影，将主角替换为所选角色图"
            onClick={() =>
              onSpawnGeneratorNode({
                use: 'video',
                action: 'character-replace',
                inputs: [
                  { nodeKey: sourceNodeKeys[0], slot: 'subject' },
                  { nodeKey: videoNodeKeys[0], slot: 'motion-video' },
                  ...textInputs,
                ],
                prompt: textJoined,
                placement: anchorPlacement,
              })
            }
          >
            <Sparkles size={11} /> 视频换人
          </button>
        </>
      )}

      {canLipSync && (
        <button
          type="button"
          className="cc-multi-ai"
          title="用所选音频驱动人像开口说话"
          onClick={() =>
            onSpawnGeneratorNode({
              use: 'video',
              action: 'lip-sync',
              inputs: [
                { nodeKey: sourceNodeKeys[0], slot: 'subject' },
                { nodeKey: audioNodeKeys[0], slot: 'driver-audio' },
                ...textInputs,
              ],
              prompt: textJoined,
              placement: anchorPlacement,
            })
          }
        >
          <AudioLines size={11} /> 对口型
        </button>
      )}

      {canBridgeTwoVideos && (
        <button
          type="button"
          className="cc-multi-ai"
          title="自动抽取左视频尾帧与右视频首帧，生成流畅过渡镜头"
          onClick={() => onBridgeTwoVideos?.(videoAssetIds[0], videoAssetIds[1], anchorPlacement)}
        >
          <Clapperboard size={11} /> 尾接首过渡
        </button>
      )}

      {canCombineVisualAudio && (
        <button
          type="button"
          className="cc-multi-ai"
          title="按音频时长自动对齐画面并生成带字幕分镜"
          onClick={() => onCombineVisualAudio?.(visualAssetIds[0], audioAssetIds[0])}
        >
          <AudioLines size={11} /> 合为带声分镜
        </button>
      )}

      {canSpatial25D && (
        <button
          type="button"
          className="cc-multi-ai"
          title="把所选 2–4 张图片按前后景纵深合成为 2.5D 立体空间镜"
          onClick={() => onCreateSpatial25D?.(imageAssetIds.slice(0, 4), anchorPlacement)}
        >
          <Box size={11} /> 2.5D 立体景深
        </button>
      )}

      {canTriageImages && (
        <button
          type="button"
          title="对比所选候选图并标星推荐最佳帧"
          onClick={() => onTriageAssets?.(imageAssetIds)}
        >
          <Star size={11} /> 挑最佳帧
        </button>
      )}

      {canAutoTag && (
        <button
          type="button"
          title="自动为所选素材标记用途（角色 / 场景 / 道具 / 配音 / 配乐）"
          onClick={() => onAutoTagAssets?.(allSelectedAssetIds)}
        >
          <Tag size={11} /> 标记用途
        </button>
      )}

      {hasAnyAiOrCombo && <span className="cc-tb-sep" />}

      {canAddToChat && (
        <button
          type="button"
          onClick={() => {
            const refs = onCollectRefs(selectedNodeIds);
            if (onAddRefsToChat && refs.length) onAddRefsToChat(refs, false);
          }}
        >
          <AtSign size={11} /> 添加到对话
        </button>
      )}
      <button type="button" onClick={() => onCreateGroup(selectedNodeIds)}>
        <Group size={11} /> 成组
      </button>
      <button type="button" onClick={() => onPackNodes(selectedNodeIds)}>
        <Package size={11} /> 打成素材包
      </button>
      <button type="button" onClick={() => onLinkNodes(selectedNodeIds)}>
        <Link2 size={11} /> 建立关联
      </button>
      <button type="button" onClick={() => onAppendToTimeline(selectedNodeIds)}>
        <Film size={11} /> 串入时间线
      </button>
      {selectedNodeIds.some((k) => k.startsWith('asset:') || k.startsWith('ent:') || k.startsWith('comp:')) && (
        <button
          type="button"
          title="从画布收起所选素材（不删除工程文件，随时可恢复）"
          onClick={() => onHideNodes(selectedNodeIds)}
        >
          <EyeOff size={11} /> 移出画布
        </button>
      )}
      {onDeleteNodes && (
        <button
          type="button"
          className="cc-multi-danger"
          title="从当前项目删除所选资产/节点（支持 ⌘Z 撤销；已锁定镜头受保护）"
          onClick={() => onDeleteNodes(selectedNodeIds)}
        >
          <Trash2 size={11} /> 删除
        </button>
      )}
      {selectedNodeIds.some((k) => k.startsWith('shot:')) && canSaveClipsAsAsset && onSaveClipsAsAsset && (
        <button
          type="button"
          onClick={() => {
            const chosenShots = selectedNodeIds
              .filter((k) => k.startsWith('shot:'))
              .map((k) => shots.find((s) => `shot:${s.id}` === k))
              .filter((x): x is CompositeShot => Boolean(x));
            const allClips = chosenShots.flatMap((s) => [...s.compositeClips, ...s.captionClips]);
            if (allClips.length) onSaveClipsAsAsset(allClips);
          }}
        >
          <BookmarkPlus size={11} /> 存为资产
        </button>
      )}
      <button type="button" className="cc-multi-close" aria-label="取消多选" onClick={onClearSelection}>
        <X size={11} />
      </button>
    </div>
  );
});

import React from 'react';
import { matchReferenceSeconds, quoteVideo, videoMediaIssue } from '../core/videoDelivery';
import {
  modelInputCapabilities,
  videoConnectionIssue,
  isHappyWan,
  isMagi,
  parseHappyWanEndpoint,
} from '../core/models';
import type { ModelDefinition, Project, Settings } from '../core/types';

type Plan = {
  modelId: string;
  resolution?: string;
  seconds?: number;
  aspectRatio?: string;
  generateAudio?: boolean;
};
const intents = ['快速预览', '高画质', '人物一致', '跟随运镜', '首尾帧'] as const;
type Intent = (typeof intents)[number];

// Rank only declared capabilities. No claims about price, latency or visual fidelity.
export function chooseVideoPlan(
  settings: Settings,
  intent: Intent,
  refs: {
    images: number;
    videos: number;
    audios: number;
    last: boolean;
  },
  current?: string,
): Plan | undefined {
  const choices = settings.models.flatMap((m) => {
    if (
      !m.capabilities.includes('video') ||
      !settings.providers.some((p) => p.id === m.providerId && (p.hasApiKey || !p.requiresKey))
    )
      return [];
    const provider = settings.providers.find((p) => p.id === m.providerId)!;
    if (videoConnectionIssue(m, provider, refs.videos, settings.mediaStorage)) return [];
    const c = modelInputCapabilities(m);
    if (c.supportsDriverAudio || c.supportsMotionVideo) return [];
    const imageCount = intent === '首尾帧' ? Math.min(refs.images, 1) : refs.images;
    if (imageCount + refs.videos + refs.audios > (c.maxTotalReferences ?? Infinity)) return [];
    if (
      imageCount > c.maxReferences ||
      refs.videos > (c.maxReferenceVideos ?? 0) ||
      refs.audios > (c.maxReferenceAudios ?? 0) ||
      (refs.last && !c.supportsLastFrame)
    )
      return [];
    if (c.requiresReference && !refs.images && !refs.videos && intent !== '人物一致' && intent !== '首尾帧')
      return [];
    if (intent === '人物一致' && !c.maxReferences) return [];
    if (intent === '跟随运镜' && !c.maxReferenceVideos) return [];
    if (intent === '首尾帧' && !c.supportsLastFrame) return [];
    const sizes = (c.resolutions || [])
      .filter((s) => Number.isFinite(parseInt(s)))
      .sort((a, b) => parseInt(a) - parseInt(b));
    const resolution = intent === '快速预览' ? sizes[0] : intent === '高画质' ? sizes.at(-1) : undefined;
    const score = resolution
      ? parseInt(resolution) * (intent === '快速预览' ? -1 : 1)
      : intent === '快速预览' || intent === '高画质'
        ? -10000
        : 0;
    const seconds = intent === '快速预览' && c.durationRange ? Math.min(5, c.durationRange[1]) : undefined;
    return [
      {
        score: score + (m.id === current ? 0.5 : 0),
        plan: {
          modelId: m.id,
          resolution,
          seconds: seconds ? Math.max(seconds, c.durationRange![0]) : undefined,
          aspectRatio: undefined,
          generateAudio: undefined,
        },
      },
    ];
  });
  return choices.sort((a, b) => b.score - a.score)[0]?.plan;
}

interface VideoPlanProps {
  settings: Settings;
  project: Project;
  model?: ModelDefinition;
  values?: Partial<Plan>;
  images: string[];
  videos: string[];
  audios: string[];
  last?: string;
  count?: number;
  onPlan?: (plan: Plan, intent: Intent) => void;
  onSeconds?: (seconds: number) => void;
  problem?: string;
}

export function videoInputProblem(
  settings: Settings | undefined,
  project: Project,
  model: ModelDefinition | undefined,
  videos: string[],
  audios: string[],
  values?: Pick<Plan, 'seconds' | 'resolution' | 'aspectRatio'>,
) {
  if (!settings || !model || !(isHappyWan(model.modelId) || isMagi(model.modelId))) return;
  const provider = settings.providers.find((p) => p.id === model.providerId);
  if (!provider) return '未找到服务连接';
  const caps = modelInputCapabilities(model);
  const seconds = Number(values?.seconds ?? model.parameters.duration ?? 5);
  if (!caps.durationRange) return '请核对视频模型与接口协议';
  const [min, max] = caps.durationRange;
  if (seconds !== -1 && (!Number.isInteger(seconds) || seconds < min || seconds > max))
    return '时长须为 ' + min + '–' + max + ' 的整数秒';
  const size = String(values?.resolution || model.parameters.resolution || '');
  if (size && !caps.resolutions?.some((r) => r.toLowerCase() === size.toLowerCase()))
    return '请选择 ' + caps.resolutions?.join(' / ');
  const ratio = String(values?.aspectRatio || model.parameters.ratio || '');
  if (ratio && !caps.aspectRatios?.includes(ratio)) return '该模型不支持所选视频比例';
  const v = project.assets.filter((a) => videos.includes(a.id));
  const a = project.assets.filter((a) => audios.includes(a.id));
  if (v.length !== videos.length || a.length !== audios.length) return '参考素材已变更，请重新选择';
  return videoMediaIssue(model, provider, settings.mediaStorage, v, a);
}

export function VideoPlan({
  settings,
  project,
  model,
  values,
  images,
  videos,
  audios,
  last,
  count = 1,
  onPlan,
  onSeconds,
  problem,
}: VideoPlanProps) {
  const [note, setNote] = React.useState('');
  const caps = modelInputCapabilities(model);
  const seconds =
    values?.seconds ??
    model?.parameters.duration ??
    model?.parameters.seconds ??
    (model && isMagi(model.modelId) ? 5 : model && isHappyWan(model.modelId) ? -1 : undefined);
  const size = values?.resolution || model?.parameters.resolution;
  const audio = values?.generateAudio ?? model?.parameters.generate_audio ?? model?.parameters.audio;
  const refs = [...images, ...videos, ...audios, ...(last ? [last] : [])];
  const provider = settings.providers.find((p) => p.id === model?.providerId);
  const movies = project.assets.filter((a) => videos.includes(a.id));
  const matched = matchReferenceSeconds(model, movies);
  const inputSeconds = movies.reduce((s, a) => s + a.duration, 0);
  const quote =
    provider && model && !problem && movies.length === videos.length
      ? quoteVideo({
          provider,
          modelId: model.modelId,
          resolution: size ? String(size) : undefined,
          seconds: Number(seconds),
          inputSeconds,
          count,
        })
      : undefined;
  const space = provider && parseHappyWanEndpoint(provider.baseUrl);
  const description = [
    seconds === -1 ? '智能时长' : seconds ? seconds + ' 秒' : '默认时长',
    size || '默认画质',
    caps.supportsAudioToggle && audio !== undefined ? (audio ? '有伴音' : '无伴音') : '伴音依模型',
    count + ' 条',
  ].join(' · ');
  return (
    <div className="creator-video-plan">
      {onPlan && (
        <select
          aria-label="按创作意图选模型"
          value=""
          onChange={(e) => {
            const intent = e.target.value as Intent;
            const p = chooseVideoPlan(
              settings,
              intent,
              { images: images.length, videos: videos.length, audios: audios.length, last: !!last },
              model?.id,
            );
            if (!p) {
              setNote('已配置的模型中没有匹配项，原选择已保留。');
              return;
            }
            if (
              intent === '首尾帧' &&
              (videos.length || audios.length || images.length + Number(!!last) > 2)
            ) {
              setNote('请保留两张图片，移除其他参考素材。');
              return;
            }
            if (intent === '跟随运镜')
              p.seconds = matchReferenceSeconds(
                settings.models.find((m) => m.id === p.modelId),
                movies,
              );
            onPlan(p, intent);
            setNote(
              {
                快速预览: '优先较低分辨率、短时长。',
                高画质: '优先可用的最高分辨率。',
                人物一致: '请加入角色参考图，核对提示词中的人物。',
                跟随运镜: movies.length
                  ? p.seconds
                    ? '已按参考视频对齐到整秒。'
                    : '请核对参考时长与运镜提示词。'
                  : '请加入预演视频，说明需要保留的运镜。',
                首尾帧: '请核对首帧与尾帧图片。',
              }[intent],
            );
          }}
        >
          <option disabled value="">
            按创作意图选模型
          </option>
          {intents.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
      )}
      {note && <span role="status">{note}</span>}
      {model && (
        <>
          {problem && (
            <div role="alert" className="video-problem">
              {problem}
            </div>
          )}
          {matched && onSeconds && matched !== Number(seconds) && !problem && (
            <button type="button" className="match-motion" onClick={() => onSeconds(matched)}>
              匹配参考时长 · {matched} 秒
            </button>
          )}
          <details>
            <summary>
              {description} · {refs.length ? '上传 ' + refs.length + ' 项' : '无参考素材'}
              {!problem && <strong className="video-estimate">{quote?.label || '费用待定'}</strong>}
            </summary>
            <div className="video-breakdown">
              <div>
                {provider?.name} / {model.name}
                {quote && ' · ' + quote.region}
              </div>
              {refs.map((id, i) => {
                const asset = project.assets.find((a) => a.id === id);
                return (
                  <div key={id + '-' + i}>
                    {i + 1}. {asset?.name || '素材已失效'}
                    {asset && (asset.kind === 'video' || asset.kind === 'audio')
                      ? ' · ' + Number(asset.duration.toFixed(2)) + ' 秒'
                      : ''}
                  </div>
                );
              })}
              {provider?.protocol === 'sandai' && videos.length + audios.length > 0 && (
                <div>参考音视频将保存到 Sand AI 组织素材库，不会自动删除。</div>
              )}
              {space && videos.length + audios.length > 0 && (
                <div>
                  {['cn-beijing', 'ap-southeast-1'].includes(space.region)
                    ? '参考音视频将上传到百炼临时存储。'
                    : videos.length
                      ? '参考视频通过临时存储分享。音频随请求发送。'
                      : '参考音频随请求发送。'}
                </div>
              )}
              {quote ? (
                <>
                  <div>
                    {quote.inputRate && inputSeconds
                      ? '输入 ' + Number(inputSeconds.toFixed(3)) + ' 秒 × ¥' + quote.inputRate + ' + '
                      : ''}
                    输出 {Number(seconds) === -1 ? '智能时长' : seconds + ' 秒'} × ¥{quote.outputRate}
                    {count > 1 ? '，合计 ' + count + ' 条' : ''}
                  </div>
                  <div>
                    {!quote.inputRate && inputSeconds > 0 ? '仅估算输出部分。' : ''}
                    <a href={quote.url} target="_blank" rel="noreferrer">
                      公开单价
                    </a>{' '}
                    · {quote.date}，不含优惠或存储费，实际以账单为准。
                  </div>
                </>
              ) : (
                !problem && <div>缺少可核对的单价或参数，实际费用以服务商账单为准。</div>
              )}
            </div>
          </details>
        </>
      )}
    </div>
  );
}

import {
  isHappyWan,
  isMagi,
  modelInputCapabilities,
  parseHappyWanEndpoint,
  HAPPYWAN_REGIONS,
  SAND_API,
  videoConnectionIssue,
} from './models';
import type { Asset, ModelDefinition, ProviderConnection, Settings } from './types';

// Public realtime CNY list prices. Keep this offline and tied to the official
// endpoints. Custom gateways and test fixtures can use different billing.
export const VIDEO_PRICE_DATE = '2026-12-12';
const pricePages = {
  'magi-2': 'https://platform.sandai.cn/docs/model-pricing/',
  happywan: 'https://help.aliyun.com/zh/model-studio/happywan',
  'happywan-prime': 'https://help.aliyun.com/zh/model-studio/happywan-prime',
  'happywan-prime-us': 'https://help.aliyun.com/zh/model-studio/happywan-prime-us',
};
const rates = {
  standard: [
    [0.3, 0.3],
    [0.6, 0.6],
    [1.2, 1.2],
  ],
  prime: [
    [0.27, 0.45],
    [0.54, 0.9],
    [1.08, 1.8],
  ],
  international: [
    [0.37471, 0.37471],
    [0.74942, 0.74942],
    [1.49884, 1.49884],
  ],
  internationalPrime: [
    [0.297503, 0.495838],
    [0.612506, 1.020844],
    [1.225012, 2.041687],
  ],
};
export interface VideoQuoteInput {
  provider: Pick<ProviderConnection, 'protocol' | 'baseUrl'>;
  modelId: string;
  resolution?: string;
  seconds: number;
  inputSeconds: number;
  count?: number;
}
export function quoteVideo({
  provider,
  modelId,
  resolution,
  seconds,
  inputSeconds,
  count = 1,
}: VideoQuoteInput) {
  const id = modelId.trim().toLowerCase();
  if (!Number.isFinite(inputSeconds) || inputSeconds < 0 || !Number.isInteger(count) || count < 1) return;
  const magi = isMagi(id);
  const space = parseHappyWanEndpoint(provider.baseUrl);
  let inputRate = 0;
  let outputRate = 0;
  if (magi && provider.protocol === 'sandai' && provider.baseUrl.replace(/\/$/, '') === SAND_API) {
    if (resolution && resolution.toUpperCase() !== '1080P') return;
    outputRate = 0.5;
  } else if (isHappyWan(id) && space && ['dashscope', 'happywan'].includes(provider.protocol)) {
    const us = id === 'happywan-prime-us';
    if (us && space.region !== 'us-east-1') return;
    const intl = space.region === 'ap-southeast-1' || us;
    const row =
      id === 'happywan'
        ? intl
          ? rates.international
          : rates.standard
        : intl
          ? rates.internationalPrime
          : rates.prime;
    const index = ['480P', '720P', '1080P'].indexOf(String(resolution).toUpperCase());
    if (index < 0) return;
    [inputRate, outputRate] = row[index];
  } else return;
  const [min, max] = magi ? [4, 30] : [2, 45];
  if (seconds !== -1 && (!Number.isFinite(seconds) || seconds <= 0 || seconds > max)) return;
  const cost = (s: number) => Math.round((inputSeconds * inputRate + s * outputRate) * count * 1e6) / 1e6;
  const low = cost(seconds === -1 ? min : seconds);
  const high = cost(seconds === -1 ? max : seconds);
  return {
    low,
    high,
    inputRate,
    outputRate,
    region: space ? HAPPYWAN_REGIONS[space.region as keyof typeof HAPPYWAN_REGIONS] : '中国站',
    date: VIDEO_PRICE_DATE,
    url: pricePages[id as keyof typeof pricePages],
    label:
      (magi && inputSeconds > 0 ? '输出预估' : '预估') +
      ' ¥' +
      low.toFixed(2) +
      (high === low ? '' : '–' + high.toFixed(2)),
  };
}

export function matchReferenceSeconds(model: ModelDefinition | undefined, videos: readonly Asset[]) {
  if (!model || videos.length !== 1 || (!isMagi(model.modelId) && !isHappyWan(model.modelId))) return;
  const seconds = videos[0].duration;
  const range = modelInputCapabilities(model).durationRange;
  if (!range || !Number.isFinite(seconds) || seconds < range[0] || seconds > range[1]) return;
  return Math.round(seconds);
}

export function videoMediaIssue(
  model: ModelDefinition,
  provider: ProviderConnection,
  mediaStorage: Settings['mediaStorage'],
  videos: readonly Asset[],
  audios: readonly Asset[],
) {
  const magi = isMagi(model.modelId);
  if (!magi && !isHappyWan(model.modelId)) return;
  const problem = videoConnectionIssue(model, provider, videos.length, mediaStorage);
  if (problem) return problem;
  const limit = magi ? 30 : 45;
  for (const items of [videos, audios]) {
    for (const a of items) {
      if (a.offline) return '「' + a.name + '」已离线，请重新连接原素材';
      if (!Number.isFinite(a.duration) || a.duration < 2 || a.duration > limit)
        return '「' + a.name + '」参考时长须为 2–' + limit + ' 秒';
      const video = a.kind === 'video';
      if (video ? !/\.(mp4|mov)$/i.test(a.path) : !/\.(mp3|wav)$/i.test(a.path))
        return '「' + a.name + '」请使用 ' + (video ? 'MP4 或 MOV' : 'MP3 或 WAV');
      if ((a.byteSize ?? 0) > (video ? 200 : 15) * 1e6)
        return '「' + a.name + '」超过 ' + (video ? 200 : 15) + ' MB 限制';
      if (!magi && video) {
        if (a.fps && (a.fps < 24 || a.fps > 60)) return '「' + a.name + '」请转换为 24–60 fps';
        if (
          a.width &&
          a.height &&
          (Math.min(a.width, a.height) < 240 ||
            Math.max(a.width, a.height) > 4096 ||
            Math.max(a.width, a.height) > 8 * Math.min(a.width, a.height))
        )
          return '「' + a.name + '」视频宽高须为 240–4096 像素，长短边比不超过 8';
      }
    }
    if (items.reduce((s, a) => s + a.duration, 0) > limit)
      return '参考视频、音频每类合计最多 ' + limit + ' 秒，请移除部分素材';
  }
}

// Only retain numerical usage, never signed URLs or arbitrary provider data.
export function readVideoUsage(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const {
    input_video_duration: input,
    output_video_duration: output,
    SR: sr,
  } = raw as Record<string, unknown>;
  if (
    typeof input !== 'number' ||
    typeof output !== 'number' ||
    !Number.isFinite(input) ||
    !Number.isFinite(output) ||
    input < 0 ||
    output <= 0
  )
    return;
  return {
    input,
    output,
    ...(typeof sr === 'number' && [480, 720, 1080].includes(sr) ? { resolution: sr + 'P' } : {}),
  };
}

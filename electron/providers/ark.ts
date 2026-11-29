import { translatePromptForProvider } from '../../src/core/promptRefs';
import {
  mapSizeToAspectRatio,
  pickParams,
  type ImageDriverRequest,
  type ImageDriverResult,
  type MediaProviderDriver,
  type ProviderHttp,
  type VideoDriverRequest,
  type VideoPollResult,
  type VideoSubmitResult,
} from './types';

const ARK_VIDEO_MODEL_ALIASES: Record<string, string> = {
  'doubao-seedance-2-5-flash': 'doubao-seedance-2-5-flash-261115',
  'doubao-seedance-2-5': 'doubao-seedance-2-5-260628',
};

function resolveArkVideoModelId(modelId: string): string {
  const trimmed = modelId.trim();
  return ARK_VIDEO_MODEL_ALIASES[trimmed.toLowerCase()] || trimmed;
}

const ARK_STATUS_MAP: Record<string, VideoPollResult['status']> = {
  queued: 'pending',
  pending: 'pending',
  running: 'running',
  in_progress: 'running',
  processing: 'running',
  succeeded: 'succeeded',
  completed: 'succeeded',
  failed: 'failed',
  cancelled: 'canceled',
  canceled: 'canceled',
  expired: 'expired',
};

export const arkDriver: MediaProviderDriver = {
  adapters: ['ark-image', 'ark-video'],

  async generateImage(req: ImageDriverRequest, http: ProviderHttp): Promise<ImageDriverResult> {
    const { provider, model, prompt, params, references, signal } = req;
    const size = req.resolution || req.size || (params.size ? String(params.size) : undefined);
    const background = req.background || (params.background ? String(params.background) : undefined);
    const outputFormat =
      background === 'transparent'
        ? 'png'
        : params.output_format
          ? String(params.output_format)
          : undefined;

    const imageField =
      references.length > 1
        ? references.map((r) => r.dataUri)
        : references.length === 1
          ? references[0].dataUri
          : undefined;

    const data: any = await http.json(
      provider,
      'images/generations',
      {
        ...pickParams(params, ['size', 'seed', 'watermark', 'guidance_scale', 'output_format', 'background']),
        model: model.modelId,
        prompt,
        ...(size ? { size } : {}),
        ...(background ? { background } : {}),
        ...(outputFormat ? { output_format: outputFormat } : {}),
        response_format: 'b64_json',
        ...(imageField ? { image: imageField } : {}),
      },
      { signal },
    );
    const item = data?.data?.[0];
    return {
      ...(item?.b64_json ? { b64_json: item.b64_json } : {}),
      ...(item?.url ? { url: item.url } : {}),
    };
  },

  async submitVideo(req: VideoDriverRequest, http: ProviderHttp): Promise<VideoSubmitResult> {
    const { provider, model, prompt, params, references, lastFrame, signal } = req;
    const ratio =
      req.aspectRatio ||
      mapSizeToAspectRatio(req.size) ||
      (req.size && !/^\d+[x*]\d+$/i.test(req.size) ? req.size : undefined) ||
      (params.ratio ? String(params.ratio) : undefined);
    const effectiveModelId = resolveArkVideoModelId(model.modelId);
    const rawRes = req.resolution || (params.resolution ? String(params.resolution) : undefined);
    let resolution = rawRes ? rawRes.trim().toLowerCase() : undefined;
    if (/seedance-2-5-flash/i.test(effectiveModelId) && resolution && !['480p', '720p'].includes(resolution)) {
      resolution = '720p';
    }
    const duration = req.seconds || (params.duration ? Number(params.duration) : undefined);
    const generateAudio =
      req.generateAudio !== undefined ? req.generateAudio : params.generate_audio;

    const refVideos = req.referenceVideos || [];
    const refAudios = req.referenceAudios || [];
    const hasMixedRefs = refVideos.length > 0 || refAudios.length > 0 || references.length > 1;
    const effectivePrompt = translatePromptForProvider(prompt, 'ark', {
      imageCount: references.length,
      videoCount: refVideos.length,
      audioCount: refAudios.length,
    });
    const content: Array<Record<string, unknown>> = [{ type: 'text', text: effectivePrompt }];

    if (hasMixedRefs && !lastFrame) {
      if (refVideos.length > 0 || refAudios.length > 0) {
        await http.onStage(refVideos.length > 0 ? '正在准备参考视频直链' : '正在编码多模态参考素材');
      }
      for (const ref of references) {
        content.push({
          type: 'image_url',
          image_url: { url: ref.dataUri },
          role: 'reference_image',
        });
      }
      for (const vid of refVideos) {
        await http.onStage('正在上传参考视频至临时存储');
        const uploadedUrl = http.uploadTempMediaUrl ? await http.uploadTempMediaUrl(vid, signal) : null;
        if (!uploadedUrl) {
          throw new Error(
            '火山方舟 Seedance 参考视频要求可访问的 HTTPS 直链（不支持本地 Base64）。请前往「设置 → 素材与存储」开启临时媒体存储（推荐火山引擎 TOS 私有桶，自动生成 15 分钟签名直链），或直接切换为免外部存储的 MiniMax H3 / 通义万相 3.0。',
          );
        }
        content.push({
          type: 'video_url',
          video_url: { url: uploadedUrl },
          role: 'reference_video',
        });
      }
      for (const aud of refAudios) {
        const uploadedUrl = http.uploadTempMediaUrl ? await http.uploadTempMediaUrl(aud, signal) : null;
        if (uploadedUrl) {
          content.push({
            type: 'audio_url',
            audio_url: { url: uploadedUrl },
            role: 'reference_audio',
          });
        } else {
          const prepared = await http.prepareInlineMedia(aud, 8 * 1024 * 1024, signal);
          const arkAudioUri = prepared.dataUri.replace(/^data:audio\/mpeg;base64,/i, 'data:audio/mp3;base64,');
          content.push({
            type: 'audio_url',
            audio_url: { url: arkAudioUri },
            role: 'reference_audio',
          });
        }
      }
    } else if (lastFrame || references.length === 1) {
      if (references[0]) {
        content.push({
          type: 'image_url',
          image_url: { url: references[0].dataUri },
          role: 'first_frame',
        });
      }
      if (lastFrame) {
        content.push({
          type: 'image_url',
          image_url: { url: lastFrame.dataUri },
          role: 'last_frame',
        });
      }
    }

    const data: any = await http.json(
      provider,
      'contents/generations/tasks',
      {
        ...pickParams(params, ['seed', 'watermark', 'camera_fixed']),
        model: effectiveModelId,
        content,
        ...(resolution ? { resolution } : {}),
        ...(ratio ? { ratio } : {}),
        ...(duration ? { duration: Number(duration) } : {}),
        ...(generateAudio !== undefined ? { generate_audio: Boolean(generateAudio) } : {}),
      },
      { signal },
    );
    const remoteId = data?.id;
    if (typeof remoteId !== 'string' || !remoteId) {
      throw new Error('火山方舟未返回云任务 ID，请核对推理接入点/模型 ID 与控制台记录');
    }
    return { remoteId, initialStatus: 'queued' };
  },

  async pollVideo(provider, remote, http, signal): Promise<VideoPollResult> {
    const res = await http.request(provider, `contents/generations/tasks/${encodeURIComponent(remote.id)}`, {
      signal,
    });
    const data: any = await res.json();
    const raw = String(data.status || '').toLowerCase();
    const status = ARK_STATUS_MAP[raw];
    if (!status) throw new Error('火山方舟返回了无法识别的云任务状态，请核对服务商记录');
    const progress = Number(data.progress);
    const fraction = Number.isFinite(progress) ? Math.min(0.95, Math.max(0, progress / 100)) : undefined;
    if (status === 'succeeded') {
      const videoUrl =
        data.content?.video_url ||
        (Array.isArray(data.content)
          ? data.content.find((c: any) => typeof c?.video_url === 'string')?.video_url
          : undefined) ||
        data.output?.video_url;
      return { status, videoUrl };
    }
    if (status === 'failed' || status === 'canceled' || status === 'expired') {
      return { status, errorMessage: data.error?.message || `云任务已终止（${status}）` };
    }
    return { status, progress: fraction };
  },
};

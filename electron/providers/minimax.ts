import type { ProviderConnection } from '../../src/core/types';
import { translatePromptForProvider } from '../../src/core/promptRefs';
import {
  mapSizeToAspectRatio,
  pickParams,
  type EncodedMediaFile,
  type ImageDriverRequest,
  type ImageDriverResult,
  type MediaProviderDriver,
  type ProviderHttp,
  type SpeechDriverRequest,
  type SpeechDriverResult,
  type VideoDriverRequest,
  type VideoPollResult,
  type VideoSubmitResult,
} from './types';

const MINIMAX_STATUS_MAP: Record<string, VideoPollResult['status']> = {
  preparing: 'pending',
  queueing: 'pending',
  queuing: 'pending',
  queued: 'pending',
  pending: 'pending',
  processing: 'running',
  running: 'running',
  in_progress: 'running',
  success: 'succeeded',
  succeeded: 'succeeded',
  completed: 'succeeded',
  fail: 'failed',
  failed: 'failed',
  cancelled: 'canceled',
  canceled: 'canceled',
  expired: 'expired',
};

function assertMiniMaxOk(data: any, action: string) {
  const code = data?.base_resp?.status_code;
  if (typeof code === 'number' && code !== 0) {
    const msg = data?.base_resp?.status_msg || `错误码 ${code}`;
    throw new Error(`MiniMax ${action}失败 (${code})：${msg}`);
  }
}

export function isMiniMaxV2Video(modelId: string): boolean {
  return /^minimax-h3/i.test(modelId.trim());
}

export function isMiniMaxH3Image(modelId: string): boolean {
  return /h3-image/i.test(modelId.trim());
}

async function uploadMiniMaxFile(
  provider: ProviderConnection,
  file: EncodedMediaFile,
  http: ProviderHttp,
  signal: AbortSignal,
): Promise<string> {
  const maxRawBytes = file.kind === 'video' ? 14 * 1024 * 1024 : 8 * 1024 * 1024;
  const prepared = await http.prepareInlineMedia(file, maxRawBytes, signal);
  try {
    const form = new FormData();
    form.set('purpose', 'video_generation_input');
    const safeName =
      prepared.fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || (file.kind === 'video' ? 'ref.mp4' : 'ref.mp3');
    form.set('file', new Blob([new Uint8Array(prepared.buffer)], { type: prepared.mime }), safeName);
    const res = await http.request(provider, 'files/upload', {
      method: 'POST',
      body: form,
      signal,
      baseKind: 'v1',
    });
    const data: any = await res.json();
    assertMiniMaxOk(data, '上传参考素材');
    const fileId = data?.file?.file_id ?? data?.file_id;
    if (fileId !== undefined && fileId !== null && String(fileId).trim()) {
      return `mm_file://${String(fileId).trim()}`;
    }
    return prepared.dataUri;
  } catch (err: any) {
    if (signal.aborted) throw err;
    const status = typeof err?.status === 'number' ? err.status : 0;
    const msg = err instanceof Error ? err.message : String(err);
    if (
      status === 404 ||
      status === 405 ||
      status === 501 ||
      /not found|not supported|unsupported|method not allowed/i.test(msg)
    ) {
      return prepared.dataUri;
    }
    throw err;
  }
}

export const minimaxDriver: MediaProviderDriver = {
  adapters: ['minimax-image', 'minimax-video', 'minimax-speech'],

  async generateImage(req: ImageDriverRequest, http: ProviderHttp): Promise<ImageDriverResult> {
    const { provider, model, prompt, params, references, signal } = req;
    const modelId = model.modelId;
    const ratio = req.aspectRatio || mapSizeToAspectRatio(req.size) || (params.aspect_ratio ? String(params.aspect_ratio) : undefined);
    const size = req.size || (params.size ? String(params.size) : undefined);

    let data: any;
    if (isMiniMaxH3Image(modelId)) {
      if (references.length > 0) {
        data = await http.json(
          provider,
          'images/edits',
          {
            model: modelId,
            prompt,
            images: references.map((r) => ({ image_url: r.dataUri })),
            size: size || 'auto',
            n: 1,
            response_format: 'url',
          },
          { signal, baseKind: 'v1' },
        );
      } else {
        data = await http.json(
          provider,
          'images/generations',
          {
            model: modelId,
            prompt,
            ...(size ? { size } : {}),
            ...(ratio ? { aspect_ratio: ratio } : {}),
            n: 1,
            response_format: 'url',
          },
          { signal, baseKind: 'v1' },
        );
      }
    } else {
      // image-01 / image-01-live
      data = await http.json(
        provider,
        'image_generation',
        {
          ...pickParams(params, ['aspect_ratio', 'prompt_optimizer', 'seed']),
          model: modelId,
          prompt,
          ...(ratio ? { aspect_ratio: ratio } : {}),
          ...(references[0]
            ? { subject_reference: [{ type: 'character', image_file: references[0].dataUri }] }
            : {}),
          n: 1,
          response_format: 'url',
        },
        { signal, baseKind: 'v1' },
      );
    }

    assertMiniMaxOk(data, '生图');
    const url =
      data?.data?.[0]?.url ||
      data?.data?.image_urls?.[0] ||
      data?.image_urls?.[0];
    const b64 =
      data?.data?.[0]?.b64_json ||
      data?.data?.image_base64?.[0] ||
      data?.image_base64?.[0];
    return {
      ...(url ? { url: String(url) } : {}),
      ...(b64 ? { b64_json: String(b64) } : {}),
    };
  },

  async submitVideo(req: VideoDriverRequest, http: ProviderHttp): Promise<VideoSubmitResult> {
    const { provider, model, prompt, params, references, lastFrame, signal } = req;
    const modelId = model.modelId;
    const duration = req.seconds || (params.duration ? Number(params.duration) : undefined);
    const rawRes = req.resolution || (params.resolution ? String(params.resolution) : undefined);
    let resolution = rawRes ? rawRes.trim().toUpperCase() : undefined;
    // MiniMax-H3 v2 accepts only 480P / 768P / 2K (1080P or 720P triggers 400 error 2013)
    if (isMiniMaxV2Video(modelId) && resolution && !['480P', '768P', '2K'].includes(resolution)) {
      resolution = '768P';
    }
    const ratio = req.aspectRatio || mapSizeToAspectRatio(req.size) || (params.ratio ? String(params.ratio) : undefined);

    if (isMiniMaxV2Video(modelId)) {
      const generateAudio =
        req.generateAudio !== undefined ? req.generateAudio : params.generate_audio;
      const refVideos = req.referenceVideos || [];
      const refAudios = req.referenceAudios || [];
      const hasMixedRefs = refVideos.length > 0 || refAudios.length > 0 || references.length > 1;
      const effectivePrompt = translatePromptForProvider(prompt, 'minimax', {
        imageCount: references.length,
        videoCount: refVideos.length,
        audioCount: refAudios.length,
      });
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: effectivePrompt }];

      if (hasMixedRefs && !lastFrame) {
        if (refVideos.length > 0 || refAudios.length > 0) {
          await http.onStage('正在上传多模态参考素材');
        }
        for (const ref of references) {
          content.push({
            type: 'image_url',
            image_url: { url: ref.dataUri },
            role: 'reference_image',
          });
        }
        for (const vid of refVideos) {
          const url = await uploadMiniMaxFile(provider, vid, http, signal);
          content.push({
            type: 'video_url',
            video_url: { url },
            role: 'reference_video',
          });
        }
        for (const aud of refAudios) {
          const url = await uploadMiniMaxFile(provider, aud, http, signal);
          content.push({
            type: 'audio_url',
            audio_url: { url },
            role: 'reference_audio',
          });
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
        'video_generation',
        {
          model: modelId,
          content,
          ...(duration ? { duration: Number(duration) } : {}),
          ...(resolution ? { resolution } : {}),
          ...(ratio ? { ratio } : {}),
          ...(generateAudio !== undefined ? { generate_audio: Boolean(generateAudio) } : {}),
        },
        { signal, baseKind: 'v2' },
      );
      assertMiniMaxOk(data, '视频提交');
      const remoteId = data?.task_id ?? data?.task?.id ?? data?.id;
      if (typeof remoteId !== 'string' || !remoteId) {
        throw new Error('MiniMax 未返回视频任务 ID，请核对账户控制台记录');
      }
      return { remoteId, initialStatus: 'pending', apiVersion: 'v2' };
    }

    // Legacy v1: MiniMax-Hailuo-2.3 / Hailuo-02 / T2V-01-Director / I2V-01-live / S2V-01
    const body: Record<string, unknown> = {
      ...pickParams(params, ['prompt_optimizer', 'fast_pretreatment']),
      model: modelId,
      prompt,
      ...(duration ? { duration: Number(duration) } : {}),
      ...(resolution ? { resolution } : {}),
    };
    if (/^s2v-/i.test(modelId) && references[0]) {
      body.subject_reference = [{ type: 'character', image: [references[0].dataUri] }];
    } else {
      if (references[0]) body.first_frame_image = references[0].dataUri;
      if (lastFrame) body.last_frame_image = lastFrame.dataUri;
    }

    const data: any = await http.json(provider, 'video_generation', body, { signal, baseKind: 'v1' });
    assertMiniMaxOk(data, '视频提交');
    const remoteId = data?.task_id;
    if (typeof remoteId !== 'string' || !remoteId) {
      throw new Error('MiniMax 未返回视频任务 ID，请核对账户控制台记录');
    }
    return { remoteId, initialStatus: 'pending', apiVersion: 'v1' };
  },

  async pollVideo(provider, remote, http, signal): Promise<VideoPollResult> {
    const isV2 = remote.apiVersion === 'v2';
    const pollRes = isV2
      ? await http.request(provider, `query/video_generation/${encodeURIComponent(remote.id)}`, {
          signal,
          baseKind: 'v2',
        })
      : await http.request(
          provider,
          `query/video_generation?task_id=${encodeURIComponent(remote.id)}`,
          { signal, baseKind: 'v1' },
        );
    const data: any = await pollRes.json();
    assertMiniMaxOk(data, '视频查询');
    // MiniMax v2 defaults to response_format="task" ({ task: { id, status, content: { url }, file_id } })
    const taskObj: any = data?.task && typeof data.task === 'object' ? data.task : data;
    const rawStatus = String(taskObj?.status ?? data?.status ?? '').trim().toLowerCase();
    const status = MINIMAX_STATUS_MAP[rawStatus];
    if (!status) {
      throw new Error(
        `MiniMax 返回了无法识别的视频任务状态（${rawStatus || '空'}），请核对控制台记录`,
      );
    }

    if (status === 'succeeded') {
      let videoUrl =
        taskObj?.content?.url ||
        taskObj?.video_url ||
        data?.content?.url ||
        data?.video_url;
      const fileId = taskObj?.file_id || data?.file_id;
      if (!videoUrl && fileId) {
        const fileRes = await http.request(
          provider,
          `files/retrieve?file_id=${encodeURIComponent(String(fileId))}`,
          { signal, baseKind: 'v1' },
        );
        const fileData: any = await fileRes.json();
        assertMiniMaxOk(fileData, '取回视频文件');
        videoUrl = fileData.file?.download_url || fileData.download_url;
      }
      return { status, videoUrl };
    }
    if (status === 'failed' || status === 'canceled' || status === 'expired') {
      return {
        status,
        errorMessage:
          taskObj?.error?.message ||
          data?.error?.message ||
          data?.base_resp?.status_msg ||
          `云任务已终止（${status}）`,
      };
    }
    return { status };
  },

  async generateSpeech(req: SpeechDriverRequest, http: ProviderHttp): Promise<SpeechDriverResult> {
    const { provider, model, prompt, params, voice, signal } = req;
    const voiceId = String(voice || params.voice || 'male-qn-qingse');
    const speed = params.speed !== undefined ? Number(params.speed) : 1.0;
    const vol = params.vol !== undefined ? Number(params.vol) : 1.0;
    const pitch = params.pitch !== undefined ? Number(params.pitch) : 0;

    const data: any = await http.json(
      provider,
      't2a_v2',
      {
        model: model.modelId,
        text: prompt,
        stream: false,
        output_format: 'hex',
        voice_setting: {
          voice_id: voiceId,
          speed,
          vol,
          pitch,
          ...(params.emotion ? { emotion: String(params.emotion) } : {}),
        },
        audio_setting: {
          sample_rate: 32000,
          bitrate: 128000,
          format: 'mp3',
          channel: 1,
        },
      },
      { signal, baseKind: 'v1' },
    );
    assertMiniMaxOk(data, '语音合成');
    const audioField = data?.data?.audio;
    if (typeof audioField !== 'string' || !audioField) {
      throw new Error('MiniMax 语音合成未返回音频数据');
    }
    if (/^https?:\/\//i.test(audioField)) {
      return { url: audioField };
    }
    return { bytes: Buffer.from(audioField, 'hex') };
  },
};

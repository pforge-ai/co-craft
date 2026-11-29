import { basename, join } from 'node:path';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { nativeImage } from 'electron';
import type { Asset, AssetRole, EditOperation } from '../src/core/types';
import { newClip } from '../src/core/project';
import type { ProjectStore } from './store';

const inventory: readonly [string, string, AssetRole, string[]][] = [
  // ── 交互与标注音效 (UI / Typography / Motion) ──
  ['ui-click.wav', '清脆鼠标点击', 'sfx', ['点击', '界面演示', '卡点', '交互']],
  ['card-pop.wav', '卡片轻巧弹出', 'sfx', ['弹出', '图形入场', '卡点', '交互']],
  ['data-tick.wav', '数字滚动滴答', 'sfx', ['数据', '计数', '科技', '交互']],
  ['pop-bubble.wav', '气泡贴纸弹出', 'sfx', ['弹出', '贴纸', '花字', '可爱', '交互']],
  ['camera-shutter.wav', '机械单反快门', 'sfx', ['快门', '定格', '拍照', '抓帧', '交互']],
  ['typewriter-key.wav', '老式打字机敲击', 'sfx', ['打字机', '字幕', '文字', '机械', '交互']],
  ['pencil-sketch.wav', '白板铅笔沙沙', 'sfx', ['手绘', '铅笔', '白板', '书写', '讲解']],
  ['bell-ding.wav', '清脆叮咚重点提示', 'sfx', ['提示', '叮咚', '重点', '知识点', '标注']],
  ['chime-success.wav', '温暖完成揭晓和弦', 'sfx', ['完成', '揭晓', '成功', '品牌', '片尾']],
  ['alert-beep.wav', '克制科技提示音', 'sfx', ['科技', '提示', '界面', '通知', '交互']],
  ['page-flip.wav', '纸页翻动声', 'sfx', ['翻页', '书本', '章节', '转场', '文档']],
  ['swoosh-subtle.wav', '轻量标签滑入', 'sfx', ['滑入', '字幕条', '轻量', '转场', '标注']],

  // ── 转场扫风类 (Whoosh / Transition) ──
  ['slipstream.wav', '柔和空气转场', 'sfx', ['转场', '推拉', '风声', '扫屏']],
  ['whoosh-fast.wav', '疾风快切扫屏', 'sfx', ['转场', '快切', '扫风', '动感', '卡点']],
  ['whip-pan.wav', '甩镜急速掠过', 'sfx', ['甩镜', '转场', '极速', '运镜', '快切']],
  ['riser-tension.wav', '电影悬念爬升', 'sfx', ['爬升', '悬念', '预告片', '转场', '高潮']],
  ['reverse-swell.wav', '倒放钹片过渡', 'sfx', ['倒放', '倒吸气', '转场', '衔接', '预告片']],
  ['shimmer-wipe.wav', '清透星光擦除', 'sfx', ['星光', '擦除', '转场', '轻盈', '闪耀']],

  // ── 冲击重音类 (Impact / Hit) ──
  ['soft-impact.wav', '章节低频落定', 'sfx', ['章节', '重音', '片头', '冲击']],
  ['glass-ident.wav', '清透玻璃音标', 'sfx', ['片头', '品牌音标', 'logo', '揭晓']],
  ['sub-boom.wav', '影院次低音重击', 'sfx', ['重击', '低音', '影院', '片头', '冲击']],
  ['cinematic-hit.wav', '铜管鼓皮电影重音', 'sfx', ['电影重音', '铜管', '鼓点', '预告片', '冲击']],
  ['braam-low.wav', '预告片低频史诗号角', 'sfx', ['号角', '史诗', '预告片', '震撼', '冲击']],
  ['glitch-burst.wav', '数字故障短促电流', 'sfx', ['故障', '电流', '赛博', '科技', '转场']],

  // ── 氛围与底乐类 (Ambience / BGM) ──
  ['pulse-bed.wav', '科技轻脉冲底乐', 'bgm', ['底乐', '科技', '预留人声', '纪录片']],
  ['warm-ambient.wav', '温暖极简环境底乐', 'bgm', ['底乐', '叙事', '预留人声', '钢琴']],
  ['lofi-chill-bed.wav', '温暖 Lo-Fi 铺底循环', 'bgm', ['底乐', 'lofi', 'vlog', '轻松', '预留人声']],
  ['tension-drone.wav', '暗黑科技悬疑低频', 'bgm', ['悬疑', '暗黑', '科幻', '铺底', '氛围']],
  ['rain-night.wav', '细腻雨夜窗外氛围', 'bgm', ['雨声', '白噪', '氛围', '夜晚', '环境音']],
  ['wind-breeze.wav', '山野清风空气底噪', 'bgm', ['风声', '自然', '氛围', '户外', '环境音']],
  ['vinyl-crackle.wav', '复古黑胶温暖底噪', 'bgm', ['黑胶', '复古', '胶片', '氛围', '底噪']],
  ['film-projector.wav', '16mm 放映机机械声', 'bgm', ['胶片', '放映机', '复古', '氛围', '机械']],
  ['heartbeat-pulse.wav', '低沉悬疑心跳节拍', 'bgm', ['心跳', '悬疑', '紧张', '节奏', '氛围']],

  // ── 内置背景底板 ──
  ['phase-turntable.jpg', '精密金属暗调纹理', 'backdrop', ['背景底板', '暗调', '工业']],
  ['tram.jpg', '城市街景浅景深', 'backdrop', ['环境参考', '街景']],
  ['ridge.jpg', '山脊柔光晨雾', 'backdrop', ['背景底板', '自然']],
];
const released = '2026-11-18T00:00:00Z';

function audioMetadata(buffer: Buffer) {
  const frames = (buffer.length - 44) / 4,
    rate = buffer.readUInt32LE(24);
  const waveform = Array.from({ length: 128 }, (_, bucket) => {
    let peak = 0;
    for (let i = Math.floor((frames * bucket) / 128); i < Math.floor((frames * (bucket + 1)) / 128); i += 8)
      peak = Math.max(peak, Math.abs(buffer.readInt16LE(44 + i * 4)) / 32768);
    return Math.sqrt(peak);
  });
  return { duration: frames / rate, waveform };
}

export async function studioCatalog(resources: string): Promise<Asset[]> {
  return Promise.all(
    inventory.map(async ([file, name, role, tags]) => {
      const path = join(resources, 'public', 'studio', file),
        image = file.endsWith('.jpg');
      const meta = image
        ? { duration: 5, thumbnail: path, ...nativeImage.createFromPath(path).getSize() }
        : audioMetadata(await readFile(path));
      return {
        id: 'studio-v1-' + file.split('.')[0],
        name,
        kind: image ? 'image' : 'audio',
        role,
        tags: [...tags],
        path,
        hasAudio: !image,
        createdAt: released,
        ...meta,
        source: {
          provider: 'CoCraft 内置积木',
          author: 'CoCraft',
          license: '离线内置，可用于个人与商业成片',
        },
      } satisfies Asset;
    }),
  );
}

export async function stageStudioAsset(projectPath: string, source: Asset): Promise<Asset> {
  const folder = join(projectPath, 'assets', 'cocraft-studio-v1');
  await mkdir(folder, { recursive: true });
  const path = join(folder, basename(source.path));
  try {
    await copyFile(source.path, path, constants.COPYFILE_EXCL);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  return { ...source, id: 'asset-' + source.id, path, thumbnail: source.kind === 'image' ? path : undefined };
}

export async function addStudioAsset(
  store: ProjectStore,
  catalog: Asset[],
  id: string,
  sequenceId: string,
  at: number,
  projectId: string,
) {
  const p = await store.project();
  const seq = p.sequences.find((s) => s.id === sequenceId);
  if (!seq || p.id !== projectId) throw new Error('工程或成片已经切换');
  const source = catalog.find((a) => a.id === id);
  if (!source) throw new Error('内置资产不存在');
  const existing = p.assets.find((a) => a.id === 'asset-' + source.id);
  const asset = existing || (await stageStudioAsset(store.path, source));
  const operations: EditOperation[] = existing ? [] : [{ type: 'addAsset', asset }];
  const clip = {
    ...newClip(asset.kind, Math.max(0, Math.round(at)), asset.id),
    name: asset.name,
    duration: Math.max(1, Math.round(asset.duration * seq.fps)),
  };
  operations.push({ type: 'addClip', sequenceId, clip });
  return {
    envelope: await store.edit({ baseRevision: p.revision, name: '添加' + asset.name, operations }),
    clipId: clip.id,
  };
}

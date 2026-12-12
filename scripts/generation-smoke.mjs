// Local HTTP contracts + real Electron, Pi, ffmpeg, and macOS synthesis. All projects and keys are fixtures.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron as electron } from 'playwright';
import { dir as mediaTools } from '@remotion/compositor-darwin-arm64';

const root = resolve('.');
const temp = await mkdtemp(join(tmpdir(), 'cocraft-model-smoke-'));
const dataDir = join(temp, 'profile');
const pngPath = join(temp, 'reference.png'),
  jpegPath = join(temp, 'shot.jpg'),
  videoPath = join(temp, 'shot.mp4');
execFileSync('/usr/bin/sips', [
  '-Z',
  '96',
  '-s',
  'format',
  'png',
  join(root, 'resources/public/coast.svg'),
  '--out',
  pngPath,
]);
execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', pngPath, '--out', jpegPath]);
execFileSync(
  join(mediaTools, 'ffmpeg'),
  [
    '-v',
    'error',
    '-loop',
    '1',
    '-framerate',
    '12',
    '-i',
    pngPath,
    '-t',
    '1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    videoPath,
  ],
  { env: { ...process.env, DYLD_LIBRARY_PATH: mediaTools } },
);
const [png, jpeg, video, wav] = await Promise.all(
  [pngPath, jpegPath, videoPath, join(root, 'resources/public/coast-ambient.wav')].map((path) =>
    readFile(path),
  ),
);
const secrets = Object.fromEntries(
  ['open', 'agent', 'google', 'anthropic', 'ark', 'dash', 'minimax', 'sandai', 'happywan'].map((id) => [id, 'fixture-' + randomUUID()]),
);
const failures = [];
const submissions = new Map();
let unlocked = false,
  assetsDownloaded = 0,
  redirectVisits = 0,
  agentStep = 0,
  mode = 'edit',
  scene,
  prepared,
  staged,
  speechAsset,
  initialRevision,
  googleAgentCalls = 0,
  minimaxUploads = 0,
  dashOssUploads = 0;
const authlessHeaders = ['authorization', 'x-api-key', 'x-goog-api-key'];
const servers = [];
let desktop, page;
let packEntry, bundledAsset;
async function serve(handler) {
  const server = createServer((req, res) =>
    Promise.resolve(handler(req, res)).catch((error) => {
      failures.push(error.message);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'fixture contract failed' } }));
    }),
  );
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  servers.push(server);
  return 'http://127.0.0.1:' + server.address().port;
}
function json(res, value, code = 200) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}
async function body(req) {
  const bytes = [];
  for await (const chunk of req) bytes.push(chunk);
  const data = Buffer.concat(bytes);
  if ((req.headers['content-type'] || '').includes('multipart/form-data'))
    return new Response(data, { headers: { 'content-type': req.headers['content-type'] } }).formData();
  return data.length ? JSON.parse(data) : {};
}
function assistant(res, index, name, args, text) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const delta = name
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'fixture-' + index,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }
    : { role: 'assistant', content: text };
  for (const [part, reason] of [
    [delta, null],
    [{}, name ? 'tool_calls' : 'stop'],
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'fixture',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: part, finish_reason: reason }],
        }) +
        '\n\n',
    );
  res.end('data: [DONE]\n\n');
}
function editingAgent(req, res, request) {
  assert.equal(request.model, 'fixture-text');
  assert.ok(
    !JSON.stringify(request.messages).includes('data:image/'),
    'text-only Agent received binary images',
  );
  if (mode === 'stop')
    return assistant(res, 0, 'generate_media', { use: 'video', prompt: 'agent-stop', modelId: 'video-ark' });
  const lastMessage = request.messages.filter((m) => m.role === 'tool').at(-1);
  let last;
  if (lastMessage) {
    const raw =
      typeof lastMessage.content === 'string'
        ? lastMessage.content
        : lastMessage.content.find((c) => c.type === 'text').text;
    try {
      last = JSON.parse(raw);
    } catch {
      last = raw;
    }
  }
  const step = agentStep++;
  if (step === 0) {
    const names = request.tools.map((t) => t.function.name);
    for (const name of [
      'list_models',
      'generate_media',
      'inspect_media',
      'transcribe_asset',
      'prepare_preset',
      'list_presets',
      'list_studio_media',
      'prepare_studio_media',
      'write',
      'compile_component',
      'preview_frame',
    ])
      assert.ok(names.includes(name), name);
    return assistant(res, step, 'read_project', {});
  }
  if (step === 1) {
    initialRevision = last.revision;
    scene = last.sequences[0].id;
    packEntry = last.components.find((c) => c.pack?.entry).workspaceEntry;
    return assistant(res, step, 'list_models', {});
  }
  if (step === 2) {
    assert.equal(last.defaults.vision, 'google-vision');
    return assistant(res, step, 'list_presets', { category: 'titles' });
  }
  if (step === 3)
    return assistant(res, step, 'prepare_preset', {
      presetId: last[0].id,
      start: 1,
      duration: 12,
      props: { text: '协议验收' },
    });
  if (step === 4) {
    prepared = last.operation;
    assert.equal(prepared.clip.props.text, '协议验收');
    return assistant(res, step, 'generate_media', {
      use: 'image',
      prompt: 'agent-image',
      modelId: 'image-open',
    });
  }
  if (step === 5) {
    staged = last.asset;
    assert.equal(staged.kind, 'image');
    return assistant(res, step, 'inspect_media', { assetId: staged.id, prompt: 'staged-frame' });
  }
  if (step === 6) {
    assert.match(last.text, /fixture vision/);
    return assistant(res, step, 'transcribe_asset', {
      assetId: speechAsset.id,
      modelId: 'asr',
      language: 'zh',
    });
  }
  if (step === 7) {
    assert.equal(last.segments.length, 1);
    return assistant(res, step, 'publish_edit', {
      baseRevision: initialRevision,
      name: '采用生成图像与可编辑预设',
      operations: [{ type: 'addAsset', asset: { id: staged.id } }, prepared],
    });
  }
  if (step === 8) {
    assert.equal(last.revision, initialRevision + 1);
    return assistant(res, step, 'preview_frame', { sequenceId: scene, frame: 1, prompt: 'preview-frame' });
  }
  if (step === 9) {
    assert.match(last.text, /fixture vision/);
    return assistant(res, step, 'list_studio_media', { kind: 'audio' });
  }
  if (step === 10) return assistant(res, step, 'prepare_studio_media', { id: last[0].id });
  if (step === 11) {
    bundledAsset = last.asset;
    return assistant(res, step, 'write', {
      path: join(dirname(packEntry), 'tone.ts'),
      content: "export const color = '#d2b493'",
    });
  }
  if (step === 12)
    return assistant(res, step, 'write', {
      path: packEntry,
      content:
        "import React from 'react';import {color} from './tone';export default function Updated(){return <div style={{color}}>素材包工作副本</div>}",
    });
  if (step === 13)
    return assistant(res, step, 'compile_component', {
      path: packEntry,
      id: 'fixture-pack-edit',
      name: '工作副本',
    });
  if (step === 14) {
    assert.ok(last.compiled.includes('#d2b493'));
    return assistant(res, step, 'publish_edit', {
      baseRevision: initialRevision + 1,
      name: '采用随附声音与修改的素材包源码',
      operations: [
        { type: 'addAsset', asset: { id: bundledAsset.id } },
        { type: 'putComponent', component: { id: last.id } },
      ],
    });
  }
  assert.equal(last.revision, initialRevision + 2);
  assistant(res, step, undefined, undefined, '协议夹具已完成');
}
async function until(read, check, description, timeout = 40000) {
  const start = Date.now();
  do {
    if (failures.length) throw new Error(failures.join('\n'));
    const value = await read();
    if (check(value)) return value;
    await delay(100);
  } while (Date.now() - start < timeout);
  throw new Error('Timeout: ' + description);
}
const cdn = await serve(async (req, res) => {
  if (req.url === '/redirected') {
    redirectVisits++;
    return json(res, { data: [] });
  }
  for (const key of authlessHeaders)
    assert.equal(req.headers[key], undefined, 'credential sent to media download');
  if (req.url === '/oss-upload' && req.method === 'POST') {
    const form = await body(req);
    assert.equal(form.get('OSSAccessKeyId'), 'fixture-oss-ak');
    assert.match(String(form.get('key')), /^dashscope-tmp\/ref-(video|audio)-/);
    assert.ok(form.get('file')?.size > 0, 'OSS upload file non-empty');
    dashOssUploads++;
    res.writeHead(200);
    res.end('ok');
    return;
  }
  assetsDownloaded++;
  res.end(req.url === '/video.mp4' ? video : png);
});
const s3Objects = new Map();
let s3PutCount = 0;
let s3GetCount = 0;
let s3DeleteCount = 0;
const s3Mock = await serve(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const key = u.pathname;
  if (req.method === 'PUT') {
    const auth = String(req.headers.authorization || '');
    assert.match(
      auth,
      /^AWS4-HMAC-SHA256 Credential=ak-fixture\/\d{8}\/cn-beijing\/s3\/aws4_request, SignedHeaders=.*Signature=[0-9a-f]{64}$/,
      'S3 PUT requires valid AWS SigV4 Authorization header',
    );
    const bytes = [];
    for await (const c of req) bytes.push(c);
    const buf = Buffer.concat(bytes);
    const hash = createHash('sha256').update(buf).digest('hex');
    assert.equal(req.headers['x-amz-content-sha256'], hash, 'S3 PUT payload SHA-256 must match');
    assert.ok(buf.length > 0, 'S3 PUT payload non-empty');
    s3Objects.set(key, buf);
    s3PutCount++;
    res.writeHead(200);
    res.end();
    return;
  }
  if (req.method === 'GET') {
    assert.equal(u.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
    assert.match(String(u.searchParams.get('X-Amz-Signature') || ''), /^[0-9a-f]{64}$/);
    const buf = s3Objects.get(key);
    if (!buf) {
      res.writeHead(404);
      res.end('NoSuchKey');
      return;
    }
    s3GetCount++;
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end(buf);
    return;
  }
  if (req.method === 'DELETE') {
    assert.match(String(req.headers.authorization || ''), /^AWS4-HMAC-SHA256 /);
    s3Objects.delete(key);
    s3DeleteCount++;
    res.writeHead(204);
    res.end();
    return;
  }
  res.writeHead(405);
  res.end();
});
const endpoint = await serve(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const google = path.startsWith('/v1beta/');
  const provider = google ? 'google' : path.split('/')[1];
  const expected = secrets[provider];
  const header = google ? 'x-goog-api-key' : provider === 'anthropic' ? 'x-api-key' : 'authorization';
  if (provider === 'redirect') {
    res.writeHead(307, { location: cdn + '/redirected' });
    return res.end();
  }
  assert.ok(expected, 'unknown route ' + path);
  assert.equal(
    req.headers[header],
    header === 'authorization' ? 'Bearer ' + expected : expected,
    'wrong credential at ' + path,
  );
  for (const key of authlessHeaders.filter((h) => h !== header)) assert.equal(req.headers[key], undefined);
  if (path.endsWith('/models')) {
    if (provider === 'dash') {
      assert.equal(path, '/dash/compatible-mode/v1/models');
      return json(res, { data: [{ id: 'qwen3.5-plus' }] });
    }
    return json(
      res,
      google
        ? { models: [{ name: 'models/gemini-fixture', displayName: 'Gemini fixture' }] }
        : { data: [{ id: 'fixture-model' }] },
    );
  }
  const data = await body(req);
  if (path === '/sandai/v1/balance') return json(res, { availableBalance: '0.00', currency: 'CNY' });
  if (path === '/sandai/v1/assets') {
    assert.ok(data.get('file')?.size);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"id":9223372036854775805}');
  }
  if (path === '/sandai/compatible/ark/api/v3/contents/generations/tasks') {
    assert.equal(data.model, 'magi-2');
    assert.equal(data.resolution, '1080p');
    assert.equal(data.ratio, '16:9');
    assert.equal(data.camera_fixed, undefined);
    assert.equal(data.generate_audio, false);
    assert.equal(data.duration, 30);
    assert.deepEqual(data.content.map((c) => c.role), [undefined, 'reference_image', 'reference_video', 'reference_audio']);
    assert.equal(data.content[2].video_url.url, 'asset://9223372036854775805');
    assert.equal(data.content[3].audio_url.url, 'asset://9223372036854775805');
    return json(res, { id: '99999999999999999' });
  }
  if (path === '/sandai/compatible/ark/api/v3/contents/generations/tasks/99999999999999999')
    return json(res, { status: 'succeeded', content: { video_url: cdn + '/video.mp4' } });
  if (path === '/happywan/api/v1/services/aigc/video-generation/video-synthesis') {
    assert.equal(req.headers['x-dashscope-async'], 'enable');
    assert.equal(data.model, 'happywan-prime');
    assert.equal(data.parameters.ratio, 'adaptive');
    assert.equal(data.parameters.resolution, '720P');
    assert.equal(data.parameters.duration, 45);
    if (data.parameters.reference_task_type === 'reference') {
      assert.equal(req.headers['x-dashscope-ossresourceresolve'], 'enable');
      assert.deepEqual(data.input.media.map((m) => m.type), ['reference_image','reference_video','reference_audio']);
      assert.match(data.input.media[1].url, /^oss:\/\//);
      assert.equal(data.input.prompt, '图1 视频1 音频1');
    } else {
      assert.equal(data.parameters.reference_task_type, 'auto');
      if (data.input.media) assert.deepEqual(data.input.media.map((m) => m.type), ['first_frame', 'last_frame']);
    }
    return json(res, { output: { task_id: 'happy-task', task_status: 'PENDING' } });
  }
  if (path === '/happywan/api/v1/tasks/happy-task')
    return json(res, { usage: {input_video_duration:3,output_video_duration:5.25,SR:720,extra:'redacted'}, output: { task_status: 'SUCCEEDED', video_url: cdn + '/video.mp4' } });
  if (path.endsWith('/images/generations')) {
    assert.ok(data.prompt);
    if (provider === 'ark') {
      if (data.model === 'doubao-seedream-5-5-261028') {
        assert.ok(Array.isArray(data.image) && data.image.length === 2, 'Seedream 5.5 receives multi-ref image array');
        assert.equal(data.background, 'transparent');
        assert.equal(data.output_format, 'png');
        assert.equal(data.size, '2K');
        return json(res, { data: [{ b64_json: png.toString('base64') }] });
      }
      assert.equal(data.model, 'ark-image-id');
      assert.equal(data.response_format, 'b64_json');
      assert.match(data.image, /^data:image\/png;base64,/);
      return json(res, { data: [{ b64_json: jpeg.toString('base64') }] });
    }
    if (provider === 'minimax') {
      assert.equal(data.model, 'MiniMax-H3-Image');
      return json(res, { data: [{ url: cdn + '/image.png' }], base_resp: { status_code: 0, status_msg: 'success' } });
    }
    assert.equal(data.model, 'custom/image-id');
    if (data.prompt === 'ssrf-alibaba')
      return json(res, { data: [{ url: 'http://100.100.100.200/latest/meta-data/' }] });
    if (data.prompt === 'ssrf-v6')
      return json(res, { data: [{ url: 'https://[::ffff:127.0.0.1]/secret' }] });
    return json(res, { data: [{ url: cdn + '/image.png' }] });
  }
  if (path.endsWith('/images/edits')) {
    if (provider === 'minimax') {
      assert.equal(data.model, 'MiniMax-H3-Image');
      assert.ok(Array.isArray(data.images) && data.images.length === 2);
      assert.match(data.images[0].image_url, /^data:image\//);
      return json(res, { data: [{ url: cdn + '/image.png' }], base_resp: { status_code: 0, status_msg: 'success' } });
    }
    assert.equal(data.get('model'), 'custom/image-id');
    assert.equal(data.get('image').type, 'image/png');
    assert.equal(data.get('size'), '1024x1024');
    return json(res, { data: [{ b64_json: png.toString('base64') }] });
  }
  if (path === '/minimax/v1/image_generation') {
    assert.equal(data.model, 'image-01');
    assert.equal(data.aspect_ratio, '16:9');
    return json(res, { data: { image_urls: [cdn + '/image.png'] }, base_resp: { status_code: 0, status_msg: 'success' } });
  }
  if (path === '/minimax/v1/t2a_v2') {
    assert.equal(data.model, 'speech-2.8-hd');
    assert.equal(data.voice_setting.voice_id, 'male-qn-qingse');
    return json(res, {
      data: { audio: wav.toString('hex'), status: 2 },
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  }
  if (path === '/minimax/v1/files/upload') {
    assert.equal(data.get('purpose'), 'video_generation_input');
    const uploaded = data.get('file');
    assert.ok(uploaded && uploaded.size > 0, 'MiniMax upload file non-empty');
    assert.match(uploaded.type, /^(video\/mp4|audio\/(wav|mpeg))$/);
    minimaxUploads++;
    return json(res, {
      file: { file_id: 'mm-upload-' + minimaxUploads },
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  }
  if (path === '/minimax/v2/video_generation') {
    assert.equal(data.model, 'MiniMax-H3');
    assert.equal(data.generate_audio, true);
    if (data.content[0]?.text === 'MiniMax H3 全模态混合') {
      assert.equal(data.resolution, '768P', 'MiniMax-H3 normalizes unsupported 1080P to 768P');
      const refImgs = data.content.filter((c) => c.role === 'reference_image');
      const refVids = data.content.filter((c) => c.role === 'reference_video');
      const refAuds = data.content.filter((c) => c.role === 'reference_audio');
      assert.equal(refImgs.length, 2);
      assert.equal(refVids.length, 1);
      assert.equal(refAuds.length, 1);
      assert.equal(refImgs[0].type, 'image_url');
      assert.match(refImgs[0].image_url.url, /^data:image\//);
      assert.equal(refVids[0].type, 'video_url');
      assert.match(refVids[0].video_url.url, /^mm_file:\/\/mm-upload-\d+$/);
      assert.equal(refAuds[0].type, 'audio_url');
      assert.match(refAuds[0].audio_url.url, /^mm_file:\/\/mm-upload-\d+$/);
      assert.equal(data.content.some((c) => c.role === 'first_frame' || c.role === 'last_frame'), false);
      return json(res, { task_id: 'mm-h3-1', base_resp: { status_code: 0, status_msg: 'success' } });
    }
    assert.equal(data.resolution, '2K');
    assert.equal(data.content.find((c) => c.role === 'first_frame')?.type, 'image_url');
    assert.equal(data.content.find((c) => c.role === 'last_frame')?.type, 'image_url');
    if (data.content[0].text === 'minimax-balance-err') {
      return json(res, { base_resp: { status_code: 1008, status_msg: 'insufficient balance' } });
    }
    return json(res, { task_id: 'mm-h3-1', base_resp: { status_code: 0, status_msg: 'success' } });
  }
  if (path === '/minimax/v2/query/video_generation/mm-h3-1') {
    return json(res, {
      task: {
        id: 'mm-h3-1',
        model: 'MiniMax-H3',
        status: 'succeeded',
        content: { url: cdn + '/video.mp4' },
      },
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  }
  if (path === '/minimax/v1/video_generation') {
    assert.equal(data.model, 'MiniMax-Hailuo-2.3');
    assert.match(data.first_frame_image, /^data:image\//);
    assert.match(data.last_frame_image, /^data:image\//);
    return json(res, { task_id: 'mm-v1-1', base_resp: { status_code: 0, status_msg: 'success' } });
  }
  if (path === '/minimax/v1/query/video_generation') {
    const qTask = new URL(req.url, 'http://localhost').searchParams.get('task_id');
    assert.equal(qTask, 'mm-v1-1');
    return json(res, {
      task_id: 'mm-v1-1',
      status: 'Success',
      file_id: 'mm-file-99',
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  }
  if (path === '/minimax/v1/files/retrieve') {
    const fid = new URL(req.url, 'http://localhost').searchParams.get('file_id');
    assert.equal(fid, 'mm-file-99');
    return json(res, {
      file: { file_id: 'mm-file-99', download_url: cdn + '/video.mp4' },
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  }
  if (path.endsWith('/audio/speech')) {
    assert.equal(data.response_format, 'wav');
    assert.equal(data.voice, 'fixture-voice');
    res.end(wav);
    return;
  }
  if (path.endsWith('/audio/transcriptions')) {
    assert.equal(data.get('file').type, 'audio/wav');
    assert.ok(data.get('file').size > 1000);
    if (data.get('model') === 'custom/plain-transcript') {
      assert.equal(data.get('timestamp_granularities[]'), null);
      return json(res, { text: '无时间戳文稿' });
    }
    assert.equal(data.get('language'), 'zh');
    assert.equal(data.get('timestamp_granularities[]'), 'segment');
    return json(res, { text: '从海岸出发', segments: [{ start: 0.05, end: 0.3, text: '从海岸出发' }] });
  }
  if (path.endsWith('/contents/generations/tasks') || path === '/open/v1/videos') {
    const ark = provider === 'ark';
    const prompt = ark ? data.content[0].text : data.get('prompt');
    assert.ok(prompt);
    if (!ark) {
      assert.equal(data.get('input_reference').type, 'image/png');
      assert.equal(data.get('seconds'), '4');
    } else if (prompt === 'seedance-fl') {
      assert.equal(data.model, 'doubao-seedance-2-5-260628');
      assert.equal(data.generate_audio, true);
      assert.equal(data.content.find((c) => c.role === 'first_frame')?.type, 'image_url');
      assert.equal(data.content.find((c) => c.role === 'last_frame')?.type, 'image_url');
    } else if (prompt === 'seedance-omni') {
      assert.equal(data.model, 'doubao-seedance-2-5-260628');
      assert.equal(data.generate_audio, true);
      const refImgs = data.content.filter((c) => c.role === 'reference_image');
      const refVids = data.content.filter((c) => c.role === 'reference_video');
      const refAuds = data.content.filter((c) => c.role === 'reference_audio');
      assert.equal(refImgs.length, 2);
      assert.equal(refVids.length, 1);
      assert.equal(refAuds.length, 1);
      assert.equal(refImgs[0].type, 'image_url');
      assert.match(refImgs[0].image_url.url, /^data:image\//);
      assert.equal(refVids[0].type, 'video_url');
      assert.ok(
        refVids[0].video_url.url.startsWith(`${s3Mock}/cocraft-test-bucket/tmp/`) &&
          refVids[0].video_url.url.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256') &&
          refVids[0].video_url.url.includes('X-Amz-Signature='),
        'Seedance reference_video must be a presigned HTTP(S) S3 URL, never base64',
      );
      assert.equal(refAuds[0].type, 'audio_url');
      assert.ok(
        refAuds[0].audio_url.url.startsWith(`${s3Mock}/cocraft-test-bucket/tmp/`) &&
          refAuds[0].audio_url.url.includes('X-Amz-Signature='),
        'Seedance reference_audio prefers presigned HTTP(S) S3 URL when storage is configured',
      );
      assert.equal(data.content.some((c) => c.role === 'first_frame' || c.role === 'last_frame'), false);
    } else if (prompt === 'recover') {
      assert.equal(data.duration, 5);
      assert.equal(data.ratio, '16:9');
      assert.equal(data.content[1].role, 'first_frame');
    }
    submissions.set(prompt, (submissions.get(prompt) || 0) + 1);
    if (prompt === 'recover' || prompt === 'agent-stop') await delay(500);
    return json(res, { id: prompt });
  }
  if (path.includes('/contents/generations/tasks/')) {
    const id = path.split('/').at(-1);
    if (id === 'failed')
      return json(res, { status: 'failed', error: { message: 'fixture secret error ' + secrets.ark } });
    if (id === 'recover' && !unlocked) return json(res, { status: 'running', progress: 5 });
    return json(res, { status: 'succeeded', content: { video_url: cdn + '/video.mp4' } });
  }
  if (path === '/open/v1/videos/compat') return json(res, { status: 'completed' });
  if (path === '/open/v1/videos/compat/content') {
    res.end(video);
    return;
  }
  if (path === '/agent/v1/chat/completions') return editingAgent(req, res, data);
  if (path.startsWith('/v1beta/models/gemini-fixture:streamGenerateContent')) {
    googleAgentCalls++;
    assert.ok(data.contents.length && data.tools.length);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(
      'data: ' +
        JSON.stringify({
          candidates: [
            {
              index: 0,
              content: { role: 'model', parts: [{ text: 'Google fixture finished.' }] },
              finishReason: 'STOP',
            },
          ],
        }) +
        '\n\n',
    );
    return;
  }
  if (path === '/v1beta/models/gemini-fixture:generateContent') {
    const parts = data.contents[0].parts;
    if (parts[0].text.includes('video-sample')) assert.equal(parts.length, 4);
    for (const part of parts.slice(1)) assert.match(part.inlineData.mimeType, /^image\//);
    return json(res, { candidates: [{ content: { parts: [{ text: 'fixture vision' }] } }] });
  }
  if (path === '/anthropic/v1/messages') {
    assert.equal(data.model, 'custom-anthropic');
    assert.equal(data.messages[0].content[1].source.type, 'base64');
    return json(res, { content: [{ type: 'text', text: 'fixture anthropic' }] });
  }
  if (path === '/open/v1/chat/completions') {
    assert.equal(data.model, 'custom/vision');
    assert.match(data.messages[0].content[1].image_url.url, /^data:image/);
    return json(res, { choices: [{ message: { content: 'fixture open vision' } }] });
  }
  if (path === '/dash/compatible-mode/v1/chat/completions') {
    if (data.model === 'qwen3-asr-flash') {
      const part = data.messages.at(-1).content[0];
      assert.equal(part.type, 'input_audio');
      assert.match(part.input_audio.data, /^data:audio\/wav;base64,/);
      assert.equal(data.asr_options.language, 'zh');
      return json(res, { choices: [{ message: { content: '千问语音识别成功' } }] });
    }
    assert.equal(data.model, 'qwen3.5-plus');
    assert.match(data.messages[0].content[1].image_url.url, /^data:image/);
    return json(res, { choices: [{ message: { content: 'fixture dashscope vision' } }] });
  }
  if (path === '/dash/api/v1/services/aigc/multimodal-generation/generation') {
    if (data.model === 'qwen-image-plus') {
      const content = data.input.messages[0].content;
      assert.ok(content.some((c) => typeof c.image === 'string' && c.image.startsWith('data:image/png;base64,')));
      assert.ok(content.some((c) => c.text === '水墨海岸'));
      return json(res, { output: { choices: [{ message: { content: [{ image: cdn + '/image.png' }] } }] } });
    }
    if (data.model === 'qwen-image-3.0-pro' || data.model === 'wan2.7-image-pro') {
      const content = data.input.messages[0].content;
      const imgs = content.filter((c) => typeof c.image === 'string');
      assert.equal(imgs.length, 2, `${data.model} receives 2 reference images`);
      assert.equal(data.parameters.size, '2K');
      return json(res, { output: { choices: [{ message: { content: [{ image: cdn + '/image.png' }] } }] } });
    }
    if (data.model === 'z-image-turbo') {
      assert.equal(data.parameters.size, '1280*720');
      return json(res, { output: { choices: [{ message: { content: [{ image: cdn + '/image.png' }] } }] } });
    }
    if (data.model === 'qwen3-tts-flash') {
      assert.equal(data.input.voice, 'Cherry');
      assert.ok(data.input.text);
      return json(res, { output: { audio: { data: wav.toString('base64') } } });
    }
  }
  if (path === '/dash/api/v1/uploads' || path === '/happywan/api/v1/uploads') {
    const sp = new URL(req.url, 'http://localhost').searchParams;
    assert.equal(sp.get('action'), 'getPolicy');
    assert.equal(sp.get('model'), provider === 'happywan' ? 'happywan-prime' : 'wan3.0-video');
    assert.equal(req.headers['x-dashscope-ossresourceresolve'], 'enable');
    return json(res, {
      data: {
        upload_host: cdn + '/oss-upload',
        upload_dir: 'dashscope-tmp',
        oss_access_key_id: 'fixture-oss-ak',
        policy: 'fixture-policy',
        signature: 'fixture-sig',
        x_oss_object_acl: 'private',
        x_oss_forbid_overwrite: 'true',
      },
    });
  }
  if (path === '/dash/api/v1/services/aigc/video-generation/video-synthesis') {
    assert.equal(req.headers['x-dashscope-async'], 'enable');
    if (data.model === 'wan2.7-i2v') {
      assert.equal(data.input.media[0].type, 'first_frame');
      assert.equal(data.input.media[1].type, 'last_frame');
      assert.equal(data.parameters.resolution, '1080P');
      return json(res, { output: { task_id: 'dash-vid-1', task_status: 'PENDING' } });
    }
    if (data.model === 'happyhorse-1.1-r2v') {
      assert.equal(data.input.media.length, 2);
      assert.equal(data.input.media[0].type, 'reference_image');
      assert.equal(data.input.media[1].type, 'reference_image');
      assert.equal(data.parameters.ratio, '16:9');
      return json(res, { output: { task_id: 'dash-vid-1', task_status: 'PENDING' } });
    }
    if (data.model === 'wan3.0-video') {
      assert.equal(data.parameters.aspect_ratio, '16:9');
      assert.equal(data.parameters.audio, true);
      if (data.input.media?.length) {
        assert.equal(req.headers['x-dashscope-ossresourceresolve'], 'enable');
        const refImgs = data.input.media.filter((m) => m.type === 'reference_image');
        const refVids = data.input.media.filter((m) => m.type === 'reference_video');
        const refAuds = data.input.media.filter((m) => m.type === 'reference_audio');
        assert.equal(refImgs.length, 2);
        assert.equal(refVids.length, 1);
        assert.equal(refAuds.length, 1);
        assert.match(refImgs[0].url, /^data:image\//);
        assert.match(refVids[0].url, /^oss:\/\/dashscope-tmp\/ref-video-/);
        assert.match(refAuds[0].url, /^oss:\/\/dashscope-tmp\/ref-audio-/);
        assert.equal(
          data.input.media.some((m) => m.type === 'first_frame' || m.type === 'last_frame'),
          false,
        );
      } else {
        assert.equal(data.parameters.duration, 10);
      }
      return json(res, { output: { task_id: 'dash-vid-1', task_status: 'PENDING' } });
    }
    assert.equal(data.model, 'wan2.6-i2v');
    assert.match(data.input.img_url, /^data:image\/png;base64,/);
    assert.equal(data.parameters.duration, 5);
    assert.equal(data.parameters.size, '1280*720');
    return json(res, { output: { task_id: 'dash-vid-1', task_status: 'PENDING' } });
  }
  if (path === '/dash/api/v1/tasks/dash-vid-1') {
    return json(res, {
      output: { task_id: 'dash-vid-1', task_status: 'SUCCEEDED', video_url: cdn + '/video.mp4' },
    });
  }
  throw new Error('unexpected route ' + path);
});
const connect = (id, protocol, baseUrl) => ({
  id,
  name: id,
  protocol,
  baseUrl,
  apiKey: secrets[id],
  requiresKey: true,
  hasApiKey: false,
});
const providers = [
  connect('ark', 'ark', endpoint + '/ark/api/v3'),
  connect('dash', 'dashscope', endpoint + '/dash/api/v1'),
  connect('minimax', 'minimax', endpoint + '/minimax'),
  connect('sandai', 'sandai', endpoint + '/sandai'),
  connect('happywan', 'happywan', endpoint + '/happywan/api/v1'),
  connect('open', 'openai', endpoint + '/open/v1'),
  connect('agent', 'openai', endpoint + '/agent/v1'),
  connect('google', 'google', endpoint),
  connect('anthropic', 'anthropic', endpoint + '/anthropic/v1'),
];
function model(id, providerId, adapter, modelId, capabilities, parameters = {}) {
  return { id, providerId, adapter, modelId, capabilities, parameters, name: id };
}
const models = [
  model('text-agent', 'agent', 'chat', 'fixture-text', ['agent']),
  model('google-agent', 'google', 'chat', 'models/gemini-fixture', ['agent']),
  model('google-vision', 'google', 'chat', 'models/gemini-fixture', ['vision']),
  model('anth-vision', 'anthropic', 'chat', 'custom-anthropic', ['vision']),
  model('open-vision', 'open', 'chat', 'custom/vision', ['vision']),
  model('dash-vision', 'dash', 'chat', 'qwen3.5-plus', ['vision']),
  model('image-open', 'open', 'openai-image', 'custom/image-id', ['image']),
  model('image-ark', 'ark', 'ark-image', 'ark-image-id', ['image']),
  model('image-seedream55', 'ark', 'ark-image', 'doubao-seedream-5-5-261028', ['image']),
  model('image-dash', 'dash', 'dashscope-image', 'qwen-image-plus', ['image']),
  model('image-qwen3', 'dash', 'dashscope-image', 'qwen-image-3.0-pro', ['image']),
  model('image-z', 'dash', 'dashscope-image', 'z-image-turbo', ['image']),
  model('image-mm-h3', 'minimax', 'minimax-image', 'MiniMax-H3-Image', ['image']),
  model('image-mm-01', 'minimax', 'minimax-image', 'image-01', ['image']),
  model('video-magi', 'sandai', 'ark-video', 'magi-2', ['video'], { camera_fixed: true }),
  model('video-happy', 'happywan', 'dashscope-video', 'happywan-prime', ['video'], { ratio: 'adaptive', resolution: '720P' }),
  model('video-ark', 'ark', 'ark-video', 'ark-endpoint-id', ['video']),
  model('video-seedance25', 'ark', 'ark-video', 'doubao-seedance-2-5', ['video']),
  model('video-dash', 'dash', 'dashscope-video', 'wan2.6-i2v', ['video']),
  model('video-wan27-i2v', 'dash', 'dashscope-video', 'wan2.7-i2v', ['video']),
  model('video-hh-r2v', 'dash', 'dashscope-video', 'happyhorse-1.1-r2v', ['video']),
  model('video-wan3', 'dash', 'dashscope-video', 'wan3.0-video', ['video']),
  model('video-mm-h3', 'minimax', 'minimax-video', 'MiniMax-H3', ['video']),
  model('video-mm-hailuo', 'minimax', 'minimax-video', 'MiniMax-Hailuo-2.3', ['video']),
  model('video-open', 'open', 'openai-video', 'compat-video-id', ['video']),
  model('cloud-speech', 'open', 'openai-speech', 'voice-model', ['speech']),
  model('speech-dash', 'dash', 'dashscope-speech', 'qwen3-tts-flash', ['speech']),
  model('speech-mm', 'minimax', 'minimax-speech', 'speech-2.8-hd', ['speech']),
  model('asr', 'open', 'openai-transcription', 'whisper-1', ['transcription']),
  model('plain-asr', 'open', 'openai-transcription', 'custom/plain-transcript', ['transcription']),
  model('asr-dash', 'dash', 'dashscope-transcription', 'qwen3-asr-flash', ['transcription']),
];
async function launch() {
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', '__CF_USER_TEXT_ENCODING'].flatMap(
      (key) => (process.env[key] ? [[key, process.env[key]]] : []),
    ),
  );
  desktop = await electron.launch({
    executablePath: process.env.COCRAFT_SMOKE_EXECUTABLE,
    args: [...(process.env.COCRAFT_SMOKE_EXECUTABLE ? [] : [root]), '--use-mock-keychain'],
    env: { ...env, COCRAFT_DATA_DIR: dataDir },
    timeout: 30000,
  });
  page = await desktop.firstWindow();
  await page.waitForSelector('.app');
}
const call = (method, payload) =>
  page.evaluate(([method, payload]) => window.cocraft.call(method, payload), [method, payload]);
const boot = () => call('boot');
const readJob = async (id) => (await boot()).jobs.find((job) => job.id === id);
const complete = async (id) => {
  const job = await until(
    () => readJob(id),
    (job) => job && job.status !== 'running',
    'job ' + id,
  );
  assert.equal(job.status, 'completed', job.error);
  return job.result;
};
async function generate(input) {
  return complete((await call('generation.start', input)).id);
}
async function task(text, modelId) {
  const sequenceId = (await boot()).current.project.sequences[0].id;
  const created = await call('tasks.create', { name: text, sequenceId });
  await call('agent.start', { taskId: created.id, prompt: text, modelId });
  return created.id;
}
const finishedTask = (id) =>
  until(
    async () => (await boot()).current.tasks.find((t) => t.id === id),
    (t) => t.status !== 'running',
    'Pi session ' + id,
    80000,
  );
async function checkSecrets(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await checkSecrets(path);
    else if (entry.isFile() && /\.(jsonl?|md|txt)$/.test(entry.name)) {
      const value = await readFile(path, 'utf8');
      for (const key of Object.values(secrets))
        assert.ok(!value.includes(key), 'plain credential in ' + basename(path));
    }
  }
}
try {
  await launch();
  const { settings } = await boot();
  const registry = {
    providers: [...settings.providers, ...providers],
    models: [...settings.models, ...models],
    defaults: {
      agent: 'text-agent',
      image: 'image-open',
      speech: 'system-speech',
      video: 'video-ark',
      vision: 'google-vision',
      transcription: 'asr',
    },
  };
  const saved = await call('settings.save', registry);
  for (const p of saved.providers) assert.equal(p.apiKey, undefined);
  const discovery = await call('providers.inspect', { providerId: 'google' });
  assert.equal(discovery.models[0].id, 'gemini-fixture');
  const dashDiscovery = await call('providers.inspect', { providerId: 'dash' });
  assert.equal(dashDiscovery.models[0].id, 'qwen3.5-plus');
  const arkPublic = saved.providers.find((p) => p.id === 'ark');
  await assert.rejects(call('providers.inspect', { provider: { ...arkPublic, baseUrl: cdn } }), /API Key/);
  await assert.rejects(
    call('providers.inspect', { provider: { ...providers[0], baseUrl: endpoint + '/redirect' } }),
  );
  assert.equal(redirectVisits, 0);
  console.log('PASS provider detection, credential scoping, redirects');
  const imported = await call('media.import', { paths: [pngPath, videoPath] });
  const img = imported.project.assets.find((a) => a.path === pngPath),
    movie = imported.project.assets.find((a) => a.path === videoPath);
  assert.ok(img && movie?.duration > 0 && movie?.thumbnail);
  speechAsset = (await generate({ use: 'speech', prompt: '从海岸出发。' })).asset;
  assert.ok(speechAsset.duration > 0 && speechAsset.waveform.some((v) => v > 0));
  assert.equal(
    (await generate({ use: 'speech', modelId: 'cloud-speech', voice: 'fixture-voice', prompt: '云配音协议' }))
      .asset.kind,
    'audio',
  );
  const artwork = (await generate({ use: 'image', prompt: '海岸插画' })).asset;
  assert.equal(artwork.width, 96);
  await generate({ use: 'image', referenceAssetId: img.id, prompt: '修改构图', size: '1024x1024' });
  const arkImage = (
    await generate({ use: 'image', modelId: 'image-ark', referenceAssetId: img.id, prompt: '近景' })
  ).asset;
  assert.equal(extname(arkImage.path), '.jpg');
  const transcript = await generate({ use: 'transcription', assetId: speechAsset.id, language: 'zh' });
  assert.deepEqual(transcript.segments, [{ start: 0.05, end: 0.3, text: '从海岸出发' }]);
  assert.deepEqual(
    (await generate({ use: 'transcription', assetId: speechAsset.id, modelId: 'plain-asr' })).segments,
    [],
  );
  for (const [modelId, expected] of [
    ['anth-vision', 'fixture anthropic'],
    ['open-vision', 'fixture open vision'],
    ['dash-vision', 'fixture dashscope vision'],
  ])
    assert.equal((await generate({ use: 'vision', assetId: img.id, modelId })).text, expected);
  assert.equal(
    (
      await generate({
        use: 'speech',
        modelId: 'speech-dash',
        voice: 'Cherry',
        prompt: '千问配音测试',
      })
    ).asset.kind,
    'audio',
  );
  const dashImage = (
    await generate({ use: 'image', modelId: 'image-dash', referenceAssetId: img.id, prompt: '水墨海岸' })
  ).asset;
  assert.equal(dashImage.width, 96);
  const dashTranscript = await generate({
    use: 'transcription',
    modelId: 'asr-dash',
    assetId: speechAsset.id,
    language: 'zh',
  });
  assert.equal(dashTranscript.text, '千问语音识别成功');
  assert.equal(dashTranscript.segments.length, 1);
  const dashVideo = (
    await generate({
      use: 'video',
      modelId: 'video-dash',
      referenceAssetId: img.id,
      prompt: '海岸起风镜头',
      seconds: 5,
      size: '1280x720',
    })
  ).asset;
  assert.ok(dashVideo.duration > 0 && dashVideo.thumbnail);
  await assert.rejects(
    call('generation.start', { use: 'video', modelId: 'video-dash', prompt: 'missing-ref' }),
    /参考图片/,
  );

  // New Multi-Provider v2 contracts (DashScope Wan2.7/HappyHorse/Wan3.0/Qwen-Image-3.0/Z-Image + Ark Seedream 5.5/Seedance 2.5 + MiniMax H3/Hailuo/H3-Image/image-01/Speech 2.8)
  const imported2 = await call('media.import', { paths: [jpegPath] });
  const img2 = imported2.project.assets.find((a) => a.path === jpegPath);
  assert.ok(img2);

  assert.equal(
    (
      await generate({
        use: 'image',
        modelId: 'image-qwen3',
        referenceAssetIds: [img.id, img2.id],
        resolution: '2K',
        prompt: '多图合成海报',
      })
    ).asset.width,
    96,
  );
  assert.equal(
    (await generate({ use: 'image', modelId: 'image-z', size: '1280x720', prompt: '极速写实' })).asset.width,
    96,
  );
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-wan27-i2v',
        referenceAssetId: img.id,
        lastFrameAssetId: img2.id,
        resolution: '1080P',
        seconds: 5,
        prompt: '首尾帧过渡',
      })
    ).asset.duration > 0,
  );
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-hh-r2v',
        referenceAssetIds: [img.id, img2.id],
        aspectRatio: '16:9',
        seconds: 5,
        prompt: '快乐马多主体参考',
      })
    ).asset.duration > 0,
  );
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-wan3',
        aspectRatio: '16:9',
        seconds: 10,
        generateAudio: true,
        prompt: '万相3.0原声镜头',
      })
    ).asset.duration > 0,
  );
  const seedream55 = (
    await generate({
      use: 'image',
      modelId: 'image-seedream55',
      referenceAssetIds: [img.id, img2.id],
      resolution: '2K',
      background: 'transparent',
      prompt: '透明前景贴片',
    })
  ).asset;
  assert.equal(extname(seedream55.path), '.png');
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-seedance25',
        referenceAssetId: img.id,
        lastFrameAssetId: img2.id,
        generateAudio: true,
        prompt: 'seedance-fl',
      })
    ).asset.duration > 0,
  );
  assert.equal(
    (await generate({ use: 'image', modelId: 'image-mm-h3', prompt: 'MiniMax 生图' })).asset.width,
    96,
  );
  assert.equal(
    (
      await generate({
        use: 'image',
        modelId: 'image-mm-h3',
        referenceAssetIds: [img.id, img2.id],
        prompt: 'MiniMax 多图编辑',
      })
    ).asset.width,
    96,
  );
  assert.equal(
    (await generate({ use: 'image', modelId: 'image-mm-01', aspectRatio: '16:9', prompt: 'image-01 测试' })).asset.width,
    96,
  );
  assert.equal(
    (await generate({ use: 'speech', modelId: 'speech-mm', voice: 'male-qn-qingse', prompt: 'MiniMax 语音测试' }))
      .asset.kind,
    'audio',
  );
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-mm-h3',
        referenceAssetId: img.id,
        lastFrameAssetId: img2.id,
        resolution: '2K',
        generateAudio: true,
        prompt: 'MiniMax H3 首尾帧',
      })
    ).asset.duration > 0,
  );
  assert.ok(
    (
      await generate({
        use: 'video',
        modelId: 'video-mm-hailuo',
        referenceAssetId: img.id,
        lastFrameAssetId: img2.id,
        prompt: '海螺 2.3 两步取回',
      })
    ).asset.duration > 0,
  );
  const mmErrJob = await call('generation.start', {
    use: 'video',
    modelId: 'video-mm-h3',
    referenceAssetId: img.id,
    lastFrameAssetId: img2.id,
    resolution: '2K',
    generateAudio: true,
    prompt: 'minimax-balance-err',
  });
  const mmErrDone = await until(
    () => readJob(mmErrJob.id),
    (j) => j?.status === 'failed',
    'minimax base_resp error surfaced',
  );
  assert.match(mmErrDone.error, /1008|insufficient balance/);

  // Multimodal mixed-input video contracts (Image + Video + Audio): MiniMax-H3, Ark Seedance 2.5, DashScope Wan 3.0
  const assertOmniLineage = (asset, label) => {
    assert.ok(asset.duration > 0, `${label} produced valid video`);
    const refs = asset.derivedFrom || [];
    assert.ok(
      refs.some((r) => r.assetId === img.id && r.via === 'omni-ref-video'),
      `${label} lineage has ref image 1`,
    );
    assert.ok(
      refs.some((r) => r.assetId === img2.id && r.via === 'omni-ref-video'),
      `${label} lineage has ref image 2`,
    );
    assert.ok(
      refs.some((r) => r.assetId === movie.id && r.via === 'omni-ref-video' && r.note === '参考视频'),
      `${label} lineage has ref video`,
    );
    assert.ok(
      refs.some((r) => r.assetId === speechAsset.id && r.via === 'omni-ref-video' && r.note === '参考音频'),
      `${label} lineage has ref audio`,
    );
    assert.deepEqual(asset.source?.referenceVideoAssetIds, [movie.id]);
    assert.deepEqual(asset.source?.referenceAudioAssetIds, [speechAsset.id]);
  };

  const mmOmni = (
    await generate({
      use: 'video',
      modelId: 'video-mm-h3',
      referenceAssetIds: [img.id, img2.id],
      referenceVideoAssetIds: [movie.id],
      referenceAudioAssetIds: [speechAsset.id],
      resolution: '1080P',
      generateAudio: true,
      prompt: 'MiniMax H3 全模态混合',
    })
  ).asset;
  assertOmniLineage(mmOmni, 'MiniMax-H3 omni');
  assert.equal(minimaxUploads, 2, 'MiniMax /v1/files/upload called for video + audio');

  // Seedance reference_video without mediaStorage configured must fail fast with helpful Chinese guidance
  const unconfiguredSeedanceJob = await call('generation.start', {
    use: 'video',
    modelId: 'video-seedance25',
    referenceAssetIds: [img.id],
    referenceVideoAssetIds: [movie.id],
    prompt: 'seedance-no-storage',
  });
  const unconfiguredDone = await until(
    () => readJob(unconfiguredSeedanceJob.id),
    (j) => j && ['failed', 'completed'].includes(j.status),
    'unconfigured Seedance reference_video should fail with storage hint',
  );
  assert.equal(unconfiguredDone.status, 'failed');
  assert.match(String(unconfiguredDone.error || ''), /HTTPS 直链|素材与存储/);

  // Test S3 temporary media storage round-trip (PUT + presigned GET + DELETE) and encrypted settings persistence
  secrets.s3 = 'sk-fixture-' + randomUUID();
  const msDraft = {
    enabled: true,
    preset: 'custom',
    endpoint: s3Mock,
    region: 'cn-beijing',
    bucket: 'cocraft-test-bucket',
    accessKeyId: 'ak-fixture',
    secretAccessKey: secrets.s3,
    pathStyle: true,
    prefix: 'tmp',
    expiresSeconds: 900,
  };
  const msTestRes = await call('mediaStorage.test', { config: msDraft });
  assert.equal(msTestRes.ok, true, 'mediaStorage.test round-trip should pass');
  assert.equal(s3PutCount, 1, 'mediaStorage.test performed 1 SigV4 PUT');
  assert.equal(s3GetCount, 1, 'mediaStorage.test performed 1 presigned GET readback');
  assert.equal(s3DeleteCount, 1, 'mediaStorage.test cleaned up probe via SigV4 DELETE');

  const savedMsSettings = await call('settings.save', { mediaStorage: msDraft });
  assert.equal(savedMsSettings.mediaStorage.enabled, true);
  assert.equal(savedMsSettings.mediaStorage.hasSecretAccessKey, true);
  assert.equal(savedMsSettings.mediaStorage.secretAccessKey, undefined, 'Secret key must never be returned to renderer');

  // Re-test mediaStorage.test omitting secretAccessKey (must reuse decrypted saved secret for matching endpoint+bucket)
  const { secretAccessKey: _omitSk, ...msWithoutSk } = msDraft;
  const msRetestRes = await call('mediaStorage.test', { config: msWithoutSk });
  assert.equal(msRetestRes.ok, true, 'mediaStorage.test should reuse saved encrypted secret for matching target');
  assert.equal(s3PutCount, 2);

  const arkOmni = (
    await generate({
      use: 'video',
      modelId: 'video-seedance25',
      referenceAssetIds: [img.id, img2.id],
      referenceVideoAssetIds: [movie.id],
      referenceAudioAssetIds: [speechAsset.id],
      generateAudio: true,
      prompt: 'seedance-omni',
    })
  ).asset;
  assertOmniLineage(arkOmni, 'Ark Seedance 2.5 omni');
  assert.equal(s3PutCount, 4, 'Ark Seedance omni uploaded reference video + audio to S3 temp storage');

  const wan3Omni = (
    await generate({
      use: 'video',
      modelId: 'video-wan3',
      referenceAssetIds: [img.id, img2.id],
      referenceVideoAssetIds: [movie.id],
      referenceAudioAssetIds: [speechAsset.id],
      aspectRatio: '16:9',
      seconds: 6,
      generateAudio: true,
      prompt: '万相3.0全模态混合',
    })
  ).asset;
  assertOmniLineage(wan3Omni, 'DashScope Wan 3.0 omni');
  assert.equal(dashOssUploads, 2, 'DashScope temp OSS uploaded video + audio');
  assert.equal((await call('providers.inspect', { providerId: 'sandai' })).verified, true);
  assert.equal((await call('providers.inspect', { providerId: 'happywan' })).verified, false);
  const refMoviePath = join(temp, 'ref.mp4');
  execFileSync(join(mediaTools, 'ffmpeg'), [
    '-v', 'error', '-loop', '1', '-framerate', '24', '-i', join(root, 'resources/public/studio/tram.jpg'),
    '-vf', 'scale=640:360', '-t', '3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', refMoviePath,
  ], { env: { ...process.env, DYLD_LIBRARY_PATH: mediaTools } });
  const refAudioPath = join(root, 'resources/public/studio/braam-low.wav');
  const media = (await call('media.import', { paths: [refMoviePath, refAudioPath] })).project.assets;
  const mixed = {
    use: 'video', prompt: '@图1 @视频1 @音频1', referenceAssetIds: [img.id],
    referenceVideoAssetIds: [media.find(a => a.path === refMoviePath).id],
    referenceAudioAssetIds: [media.find(a => a.path === refAudioPath).id],
  };
  await assert.rejects(call('generation.start', { ...mixed, modelId: 'video-magi', seconds: 31 }), /整数秒/);
  await assert.rejects(call('generation.start', { ...mixed, modelId: 'video-happy', lastFrameAssetId: img2.id }), /互斥/);
  for (const request of [
    { ...mixed, modelId: 'video-magi', seconds: 30, generateAudio: false },
    { ...mixed, modelId: 'video-happy', seconds: 45 },
    { use: 'video', modelId: 'video-happy', seconds: 45, prompt: '海岸' },
    { use: 'video', modelId: 'video-happy', seconds: 45, prompt: '开场', referenceAssetId: img.id, lastFrameAssetId: img2.id },
  ]) {
    const result = await generate(request);
    assert.ok(result.asset.duration > 0 && result.asset.thumbnail);
    const info=result.asset.videoDelivery;
    assert.ok(info.elapsedSeconds>=0);
    assert.equal(info.estimate,undefined,'custom gateways have no official quote');
    if(request.modelId==='video-happy'){
      assert.ok(info.reported);
      assert.equal(info.output,5.25);
      assert.equal(info.input,3);
      assert.equal(info.resolution,'720P');
    } else {
      assert.ok(!info.reported);
      assert.equal(info.output,result.asset.duration);
    }
  }
  assert.equal(dashOssUploads, 4);
  console.log('PASS Sand AI Magi 2 and HappyWan video, references, upload, polling and import');

  await assert.rejects(
    call('generation.start', {
      use: 'video',
      modelId: 'video-dash',
      referenceAssetIds: [img.id],
      referenceVideoAssetIds: [movie.id],
      prompt: 'unsupported-mixed',
    }),
    /不支持多模态参考视频\/音频/,
  );
  await assert.rejects(
    call('generation.start', {
      use: 'video',
      modelId: 'video-mm-h3',
      referenceAssetIds: [img.id],
      lastFrameAssetId: img2.id,
      referenceVideoAssetIds: [movie.id],
      prompt: 'mutually-exclusive-fl-and-omni',
    }),
    /互斥/,
  );

  console.log(
    'PASS Multi-Provider v2 + Omni-Modal contracts: DashScope (Qwen-Image 3.0 / Z-Image / Wan 2.7 I2V / HappyHorse 1.1 R2V / Wan 3.0 + OSS omni video+audio), Ark (Seedream 5.5 transparent multi-ref / Seedance 2.5 first+last+omni), MiniMax (H3 v2 first+last+omni /v1/files/upload mm_file:// / Hailuo v1+retrieve / H3-Image edits / image-01 / Speech 2.8 / base_resp error)',
  );
  assert.match(
    (await generate({ use: 'vision', assetId: movie.id, prompt: 'video-sample' })).text,
    /采样位置/,
  );
  console.log(
    'PASS real media import, system voice, Images generation/edit, speech, timed/plain transcription, independent vision',
  );
  const seqBefore = (await boot()).current.project;
  const cloud = await call('generation.start', {
    use: 'video',
    prompt: 'recover',
    referenceAssetId: img.id,
    seconds: 5,
    size: '1280x720',
  });
  await until(
    () => submissions.get('recover'),
    (n) => n === 1,
    'creation',
  );
  await call('jobs.cancel', { id: cloud.id });
  await until(
    () => readJob(cloud.id),
    (j) => j?.status === 'cancelled' && j.remote?.id === 'recover',
    'cancelled submission acknowledgement',
  );
  assert.equal((await boot()).current.project.revision, seqBefore.revision);
  await call('generation.resume', { id: cloud.id });
  await until(
    () => readJob(cloud.id),
    (j) => j?.remote?.status === 'running',
    'first poll',
  );
  await desktop.close();
  desktop = undefined;
  await launch();
  const restored = await readJob(cloud.id);
  assert.equal(restored.status, 'failed');
  assert.equal(restored.remote.id, 'recover');
  unlocked = true;
  await Promise.all([
    call('generation.resume', { id: cloud.id }),
    call('generation.resume', { id: cloud.id }),
  ]);
  const recovered = (await complete(cloud.id)).asset;
  assert.ok(recovered.duration > 0 && recovered.thumbnail);
  assert.equal(submissions.get('recover'), 1);
  const after = (await boot()).current.project;
  assert.equal(after.assets.filter((a) => a.id === recovered.id).length, 1);
  assert.equal(after.revision, seqBefore.revision + 1);
  await call('generation.resume', { id: cloud.id });
  assert.equal((await boot()).current.project.revision, after.revision);
  await generate({
    use: 'video',
    modelId: 'video-open',
    prompt: 'compat',
    seconds: 4,
    referenceAssetId: img.id,
  });
  const failed = await call('generation.start', { use: 'video', prompt: 'failed' });
  const terminal = await until(
    () => readJob(failed.id),
    (j) => j?.status === 'failed',
    'terminal status',
  );
  assert.equal(terminal.remote.status, 'failed');
  assert.ok(!terminal.error.includes(secrets.ark));
  await assert.rejects(call('generation.resume', { id: failed.id }), /终止/);
  const ssrfAliJob = await call('generation.start', {
    use: 'image',
    modelId: 'image-open',
    prompt: 'ssrf-alibaba',
  });
  const ssrfAliDone = await until(
    () => readJob(ssrfAliJob.id),
    (j) => j?.status === 'failed',
    'ssrf alibaba blocked',
  );
  assert.match(ssrfAliDone.error, /云元数据|内网|拦截/);
  const ssrfV6Job = await call('generation.start', {
    use: 'image',
    modelId: 'image-open',
    prompt: 'ssrf-v6',
  });
  const ssrfV6Done = await until(
    () => readJob(ssrfV6Job.id),
    (j) => j?.status === 'failed',
    'ssrf v6 blocked',
  );
  assert.match(ssrfV6Done.error, /本机|内网|拦截/);
  console.log(
    'PASS cancel during submission, restart and concurrent resume with one POST, terminal statuses, multipart Videos compatibility, SSRF blocks (100.100.100.200 & ::ffff:127.0.0.1)',
  );
  const packBaseline = await call('packs.import', { example: true });
  const original = packBaseline.project.components.find((c) => c.pack?.entry);
  const originalSource = await readFile(join(original.pack.sourceDirectory, original.pack.entry), 'utf8');
  const t = await finishedTask(await task('实际 Pi 工具组合的本地协议验收'));
  assert.equal(t.status, 'idle', JSON.stringify(t.messages.filter((m) => m.role === 'system')));
  assert.equal(agentStep, 16);
  const edited = (await boot()).current.project;
  const copy = edited.components.find((c) => c.id === 'fixture-pack-edit');
  assert.notEqual(copy.pack.sourceDirectory, original.pack.sourceDirectory);
  assert.match(await readFile(join(copy.pack.sourceDirectory, 'tone.ts'), 'utf8'), /#d2b493/);
  assert.equal(
    await readFile(join(original.pack.sourceDirectory, original.pack.entry), 'utf8'),
    originalSource,
  );
  assert.ok(edited.assets.some((a) => a.id === bundledAsset.id));
  assert.ok((await boot()).current.project.assets.some((a) => a.id === staged.id));
  const g = await finishedTask(await task('Google 主 Agent 协议验收', 'google-agent'));
  assert.equal(g.status, 'idle', JSON.stringify(g.messages.filter((m) => m.role === 'system')));
  assert.equal(googleAgentCalls, 1);
  mode = 'stop';
  const startRevision = (await boot()).current.project.revision;
  const stopping = await task('停止生成中的 Agent');
  await until(
    () => submissions.get('agent-stop'),
    (n) => n === 1,
    'agent video submission',
  );
  assert.equal(
    (await call('agent.start', { taskId: stopping, prompt: '追加说明', modelId: 'does-not-exist' })).queued,
    true,
  );
  await call('agent.stop', { taskId: stopping });
  await until(
    async () => (await boot()).jobs.find((j) => j.remote?.id === 'agent-stop'),
    (j) => j?.status === 'cancelled',
    'revoked Agent',
  );
  assert.equal((await boot()).current.project.revision, startRevision);
  await checkSecrets(dataDir);
  assert.ok(assetsDownloaded >= 2);
  assert.deepEqual(failures, []);
  console.log(
    'PASS real Pi tools, studio audio, editable pack dependencies, text-only preview analysis, Google main model, steer, stop and credential-free persistence',
  );
} finally {
  await desktop?.close();
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}

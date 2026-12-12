// Real local director recording, preview, edits and export. Both provider responses are loopback fixtures.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright';

const dir = mkdtempSync(join(tmpdir(), 'cocraft-video-'));
console.log('Local video evidence', dir);
const ffmpeg = existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
let app,
  page,
  base,
  releaseUpload,
  reference,
  uploads = 0;
const created = [],
  errors = [];
const hold = new Promise((resolve) => {
  releaseUpload = resolve;
});
const sandPath = '/sandai/compatible/ark/api/v3/contents/generations/tasks';
const server = createServer(async (req, res) => {
  const send = (v) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(v));
  };
  try {
    const path = new URL(req.url, base).pathname;
    if (path === '/magi.mp4' || path === '/happy.mp4') {
      res.setHeader('Content-Type', 'video/mp4');
      return res.end(readFileSync(join(dir, path)));
    }
    if (path === '/sandai/v1/assets' || path === '/oss-upload') {
      const data = await new Response(req, { headers: req.headers }).formData();
      const bytes = Buffer.from(await data.get('file').arrayBuffer());
      assert.ok(bytes.equals(reference), 'The uploaded reference must be the unmodified recording');
      if (++uploads === 1) await hold;
      if (path.endsWith('/assets')) {
        res.setHeader('content-type', 'application/json');
        return res.end('{"id":9223372036854775805}');
      }
      return res.end('ok');
    }
    if (path === '/happywan/api/v1/uploads') {
      assert.equal(new URL(req.url, base).searchParams.get('model'), 'happywan');
      return send({
        data: {
          upload_host: base + '/oss-upload',
          upload_dir: 'dashscope-tmp',
          oss_access_key_id: 'local',
          policy: 'local',
          signature: 'local',
          x_oss_object_acl: 'private',
          x_oss_forbid_overwrite: 'true',
        },
      });
    }
    if (path === sandPath) {
      const data = await new Response(req).json();
      created.push(data.model);
      assert.equal(data.model, 'magi-2');
      assert.equal(data.duration, 4);
      assert.equal(data.generate_audio, true);
      assert.equal(data.content[1].video_url.url, 'asset://9223372036854775805');
      return send({ id: 'magi-1' });
    }
    if (path === sandPath + '/magi-1')
      return send({ status: 'succeeded', content: { video_url: base + '/magi.mp4' } });
    if (path === '/happywan/api/v1/services/aigc/video-generation/video-synthesis') {
      const data = await new Response(req).json();
      created.push(data.model);
      assert.equal(data.model, 'happywan');
      assert.equal(data.parameters.duration, 4);
      assert.equal(data.parameters.audio, true);
      assert.equal(req.headers['x-dashscope-ossresourceresolve'], 'enable');
      assert.equal(data.input.media[0].type, 'reference_video');
      return send({ output: { task_id: 'happy-1', task_status: 'PENDING' } });
    }
    if (path === '/happywan/api/v1/tasks/happy-1')
      return send({
        output: { task_status: 'SUCCEEDED', video_url: base + '/happy.mp4' },
        usage: { input_video_duration: 4, output_video_duration: 4, SR: 720 },
      });
    throw new Error('Unexpected fixture request ' + path);
  } catch (e) {
    errors.push(e);
    res.writeHead(500);
    res.end('invalid fixture request');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
base = 'http://127.0.0.1:' + server.address().port;
const wait = (ms) => page.waitForTimeout(ms),
  q = (s) => page.locator(s),
  text = (s) => page.getByText(s, { exact: true }).first(),
  label = (s) => page.getByLabel(s, { exact: true }).first();
const call = (name, payload) => page.evaluate(([k, v]) => window.cocraft.call(k, v), [name, payload]);
const project = async () => (await call('boot')).current.project;
const shot = async () => (await project()).sequences[0].clips.find((c) => c.track === 'visual');
const capture = async (name) => {
  await wait(300);
  await page.screenshot({ path: join(dir, name + '.png'), scale: 'css' });
};
async function until(fn, what, limit = 15000) {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    if (errors.length) throw errors[0];
    const ok = await fn();
    if (ok) return ok;
    await wait(200);
  }
  throw new Error('Timeout: ' + what);
}
async function launch() {
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', '__CF_USER_TEXT_ENCODING']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  app = await _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...env, COCRAFT_DATA_DIR: join(dir, 'profile') },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e));
  await page.setViewportSize({ width: 1280, height: 800 });
  await q('.create-canvas-viewport').waitFor();
}
async function run(count) {
  await q('.cc-gen-run-btn').first().click();
  const asset = await until(
    async () => {
      const { jobs, current } = await call('boot');
      const failure = jobs.find((j) => j.status === 'failed');
      if (failure) throw new Error(failure.error);
      const ids = current.project.canvasGenerators[0].outputAssetIds;
      return ids?.length === count && current.project.assets.find((a) => a.id === ids[count - 1]);
    },
    'generated result ' + count,
    45000,
  );
  assert.equal(asset.videoDelivery.reported, count === 2);
  assert.equal(asset.videoDelivery.estimate, undefined);
  assert.equal(asset.videoDelivery.input, 4);
  assert.equal(asset.videoDelivery.output, 4);
  assert.equal(asset.source.parameters.duration, 4);
  await wait(700);
  await text('对比画面').click();
  await until(
    async () =>
      q('.compare-frame video').evaluateAll((v) => v.length === 2 && v.every((el) => el.readyState >= 2)),
    'media ready',
  );
  assert.equal(await label('右侧候选').inputValue(), asset.id);
  console.log('PASS protocol', asset.videoDelivery.modelId);
  return asset;
}
function verify(file, fps) {
  const decode = (args) =>
    execFileSync(ffmpeg, ['-loglevel', 'error', '-i', file, ...args, '-'], { maxBuffer: 32e6 });
  const rgb = decode(['-vf', 'crop=iw:12:0:4,scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo']);
  assert.equal(rgb.length, 4 * fps * 3);
  for (let i = 0; i < rgb.length; i += 3) assert.ok(rgb[i + 2] > 180 && rgb[i] < 55, 'blue at ' + i / 3);
  const pcm = decode(['-ac', '1', '-ar', '48000', '-f', 'f32le']);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  for (let k = 0; k < 4; k++) {
    const start = k * 48000 + 18000;
    let crossings = 0;
    for (let i = start; i < start + 12000; i++) if (samples[i] <= 0 && samples[i + 1] > 0) crossings++;
    assert.ok(Math.abs(880 - crossings * 4) < 15, 'tone at ' + k + 's = ' + crossings * 4);
  }
  console.log('PASS decoded', rgb.length / 3, 'blue markers and 4 × 880 Hz');
}
try {
  await launch();
  const { settings } = await call('boot');
  const providers = ['sandai', 'happywan'].map((id) => ({
    id,
    name: '本地测试 · ' + id,
    protocol: id,
    apiKey: 'test-only',
    requiresKey: true,
    hasApiKey: false,
    baseUrl: base + '/' + id + (id === 'happywan' ? '/api/v1' : ''),
  }));
  const models = providers.map(({ id }, i) => ({
    id: 'local-' + id,
    providerId: id,
    modelId: i ? 'happywan' : 'magi-2',
    name: i ? 'HappyWan · 本地测试' : 'Magi 2 · 本地测试',
    adapter: i ? 'dashscope-video' : 'ark-video',
    capabilities: ['video'],
    parameters: {
      resolution: i ? '720P' : '1080p',
      duration: 5,
      ratio: '16:9',
      ...(i ? { audio: true } : { generate_audio: true }),
    },
  }));
  await call('settings.save', {
    providers: [...settings.providers, ...providers],
    models: [...settings.models, ...models],
    defaults: { ...settings.defaults, video: models[0].id },
  });
  await page.reload();
  await q('.create-canvas-viewport').waitFor();
  await text('3D 导演棚').click();
  await wait(1300);
  await text('推轨运镜').click();
  await wait(600);
  await q('.sds-top-right .primary').click();
  await text('用刚录的运镜生成视频').waitFor({ timeout: 80000 });
  await text('用刚录的运镜生成视频').click();
  await wait(1100);
  const recording = (await project()).assets.find((a) => a.kind === 'video');
  console.log('Recording', recording.duration, recording.width, recording.height, recording.fps);
  assert.equal(recording.duration, 4);
  reference = readFileSync(recording.path);
  for (const [name, hz, color] of [
    ['magi', 440, 'red'],
    ['happy', 880, 'blue'],
  ]) {
    execFileSync(ffmpeg, [
      '-loglevel',
      'error',
      '-i',
      recording.path,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=' + hz + ':duration=4',
      '-vf',
      'scale=1280:720,drawbox=x=0:y=0:w=iw:h=60:color=' + color + ':t=fill',
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-t',
      '4',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      join(dir, name + '.mp4'),
    ]);
  }
  await capture('recording');
  const select = label('选择生成模型');
  assert.equal(await select.inputValue(), 'local-sandai');
  assert.equal(await label('视频时长').inputValue(), '4');
  assert.match(await q('.video-estimate').innerText(), /费用待定/);
  await q('.cc-gen-run-btn').first().click();
  await until(() => uploads === 1, 'first upload');
  const pending = (await call('boot')).jobs.find((j) => j.status === 'running' && j.generation);
  await call('jobs.cancel', { id: pending.id });
  releaseUpload();
  await wait(850);
  assert.deepEqual(created, []);
  assert.equal((await call('boot')).jobs.find((j) => j.id === pending.id).status, 'cancelled');
  console.log('PASS cancelled during upload without creating a remote task');
  const first = await run(1);
  await label('预览声音').selectOption(first.id);
  await text('同步播放').click();
  await wait(800);
  const state = await q('.compare-frame video').evaluateAll((v) => v.map((x) => [x.currentTime, x.muted]));
  assert.ok(state[0][0] > 0.2 && Math.abs(state[0][0] - state[1][0]) < 0.15);
  assert.deepEqual(
    state.map((x) => x[1]),
    [true, false],
  );
  await capture('reference');
  await text('加入分镜').click();
  await until(async () => (await shot())?.assetId === first.id, 'append');
  const original = await shot();
  await capture('adopted');
  const card = await q('.cc-node.shot').first().boundingBox();
  assert.ok(
    card && card.x >= 0 && card.x + card.width <= 1280 && card.y >= 0 && card.y + card.height <= 800,
    JSON.stringify(card),
  );
  await select.selectOption('local-happywan');
  await wait(700);
  assert.equal(await label('视频时长').inputValue(), '4');
  const second = await run(2);
  await label('左侧候选').selectOption(first.id);
  assert.match(await q('.compare-source select option:checked').first().innerText(), /候选 1 · Magi/);
  await text('单独看').click();
  assert.equal(await q('.compare-frame').count(), 1);
  await text('返回对比').click();
  assert.equal(await q('.compare-frame').count(), 2);
  await q('.compare-place').last().locator('select').selectOption(original.id);
  await label('预览声音').selectOption(second.id);
  await text('同步播放').click();
  await wait(600);
  await capture('comparison');
  await q('.compare-place').last().locator('button').click();
  await until(async () => (await shot())?.assetId === second.id, 'adopt');
  const chosen = await shot();
  assert.equal(chosen.id, original.id);
  assert.equal(chosen.duration, original.duration);
  assert.deepEqual(
    chosen.takes.map((t) => t.assetId),
    [first.id, second.id],
  );
  assert.deepEqual(created, ['magi-2', 'happywan']);
  assert.equal(uploads, 3);
  await call('project.undo');
  assert.equal((await shot()).assetId, first.id);
  await call('project.redo');
  assert.equal((await shot()).assetId, second.id);
  await app.close();
  await launch();
  assert.equal((await shot()).assetId, second.id);
  assert.equal((await shot()).takes.length, 2);
  console.log('PASS audition, append, replace keeping original, undo, redo, reopen');
  const seq = (await project()).sequences[0];
  await capture('reopened');
  await call('export.start', { sequenceId: seq.id, scale: 0.5 });
  const result = await until(
    async () => {
      const job = (await call('boot')).jobs.find((j) => j.type === 'export');
      if (job?.status === 'failed') throw new Error(job.error);
      return job?.status === 'completed' && job.output;
    },
    'export',
    180000,
  );
  copyFileSync(result, join(dir, 'export.mp4'));
  verify(result, seq.fps);
  assert.deepEqual(errors, []);
} catch (e) {
  await capture('error').catch(() => {});
  console.error(errors);
  throw e;
} finally {
  releaseUpload();
  await app?.close();
  server.close();
  server.closeAllConnections();
}

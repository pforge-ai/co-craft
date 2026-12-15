// Exercise real worker serialization with generated media only. No remote model or project access.
import { _electron } from 'playwright';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const hevc = process.argv.includes('--hevc');
const dir = mkdtempSync(join(tmpdir(), 'cocraft-queue-'));
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
const ffmpeg = existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const ff = (args) => execFileSync(ffmpeg, ['-v', 'error', '-nostdin', ...args], { maxBuffer: 32e6 });
console.log('Queue acceptance', dir);
const makeSource = (name, rate, duration, vfr) => {
  const useHEVC = vfr && hevc;
  const file = join(dir, name + '.mp4');
  // Visuals and tones change together every two seconds. Alternate one-second spans of 30 and 15 fps.
  const visual =
    'color=c=red:r=' +
    rate +
    (useHEVC ? ':s=3840x2160:d=' : ':s=320x180:d=') +
    duration +
    ",drawbox=c=blue:t=fill:enable='gte(mod(t,4),2)'" +
    (vfr ? ",select='lt(mod(t,2),1)+not(mod(n,2))'" : '');
  const audio = "aevalsrc='0.12*sin(2*PI*t*if(lt(mod(t,4),2),440,880))':s=48000:d=" + duration;
  ff([
    '-f',
    'lavfi',
    '-i',
    visual,
    '-f',
    'lavfi',
    '-i',
    audio,
    '-fps_mode',
    'vfr',
    '-pix_fmt',
    'yuv420p',
    ...(useHEVC
      ? ['-c:v', 'hevc_videotoolbox', '-tag:v', 'hvc1', '-b:v', '8M', '-bf', '0']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-threads:v', '2']),
    '-g',
    '30',
    '-c:a',
    'aac',
    file,
  ]);
  return file;
};
const files = [makeSource('vfr', 30, hevc ? 12 : 92, true), makeSource('fixed', 60, 4, false)];
const app = await _electron.launch({
  executablePath: exe,
  args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
  env: { ...process.env, COCRAFT_DATA_DIR: dir },
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.locator('.create-canvas-viewport').waitFor();
  const call = (op, args) =>
    page.evaluate(([method, payload]) => window.cocraft.call(method, payload), [op, args]);
  const boot = () => call('boot');
  const { project } = await call('media.import', { paths: files });
  const id = project.sequences[0].id;
  const edit = (base, operations) =>
    call('project.edit', { name: '混剪验收', projectId: base.id, baseRevision: base.revision, operations });
  const vfr = project.assets.find((a) => a.duration > 10),
    fixed = project.assets.find((a) => a.fps === 60);
  assert.ok(vfr && fixed && vfr.fps > 22 && vfr.fps < 23);
  if (hevc) {
    assert.deepEqual([vfr.width, vfr.height], [3840, 2160]);
    console.log('4K HEVC mixed-rate source', vfr.width, vfr.height, vfr.fps);
  }
  const clips = (hevc ? [1, 5, 9, 1] : [1, 41, 89, 1]).map((t, i) => ({
    id: 'cut' + i,
    name: '片段' + i,
    kind: 'video',
    track: 'visual',
    locked: false,
    start: i * 60,
    duration: 60,
    sourceIn: t * 30,
    assetId: i === 3 ? fixed.id : vfr.id,
    props: { animation: 'none', fadeIn: 0, fadeOut: 0 },
  }));
  const { project: source } = await edit(project, [
    { type: 'updateSequence', sequenceId: id, changes: { width: 480, height: 270, fps: 30 } },
    ...clips.map((clip) => ({ type: 'addClip', sequenceId: id, clip })),
  ]);
  const submit = (frameRange) => call('export.start', { sequenceId: id, frameRange, scale: 1 });
  const first = await submit([0, 29]);
  assert.equal(first.status, 'running');
  const removed = await submit([30, 59]);
  assert.equal(removed.status, 'queued');
  await page.getByLabel('后台作业', { exact: true }).first().click();
  await page.getByRole('button', { name: '取消排队', exact: true }).click();
  const full = await submit();
  assert.equal(full.status, 'queued');
  assert.equal(full.revision, source.revision);
  await page.getByText('选段 00:00.00 – 00:01.00', { exact: true }).waitFor();
  await page.getByText('整片 00:08.00', { exact: true }).waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(dir, 'queue.png'), scale: 'css' });
  const { project: after } = await edit(source, [{ type: 'deleteClip', sequenceId: id, clipId: 'cut3' }]);
  assert.equal(after.sequences[0].clips.length, 3);
  const job = (jobs, j) => jobs.find((it) => it.id === j.id);
  let complete = false;
  for (let i = 0; i < 540; i++) {
    const { jobs } = await boot();
    assert.equal(job(jobs, removed).status, 'cancelled');
    const a = job(jobs, first),
      b = job(jobs, full);
    assert.ok(!(a.status === 'running' && b.status === 'running'));
    for (const x of [a, b]) assert.notEqual(x.status, 'failed', x.error);
    if (b.status === 'completed') {
      assert.equal(a.status, 'completed');
      complete = true;
      break;
    }
    await page.waitForTimeout(400);
  }
  assert.ok(complete, 'export timeout');
  assert.equal(existsSync(removed.output), false);
  assert.equal(existsSync(removed.output + '.rendering.mp4'), false);
  const colors = (file) => {
    const rgb = ff(['-i', file, '-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', '-']);
    let result = '';
    for (let i = 0; i < rgb.length; i += 3) result += rgb[i] > 160 ? 'R' : rgb[i + 2] > 160 ? 'B' : '_';
    return result;
  };
  assert.equal(colors(first.output), 'R'.repeat(30));
  const frames = colors(full.output);
  console.log(
    'color runs',
    frames.match(/R+|B+|_+/g)?.map((t) => t[0] + t.length),
  );
  assert.equal(frames, ('R'.repeat(30) + 'B'.repeat(30)).repeat(4));
  const pcm = ff(['-i', full.output, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-']);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  for (let sec = 0; sec < 8; sec++) {
    let count = 0;
    const t = sec * 48000 + 18000;
    for (let i = t; i < t + 12000; i++) if (samples[i] <= 0 && samples[i + 1] > 0) count++;
    assert.ok(Math.abs(count * 4 - (sec % 2 ? 880 : 440)) < 16, 'unexpected tone at ' + sec);
  }
  console.log('PASS VFR 30/15 + 60 fps, queued snapshot, cancellation, 30 + 240 frames and eight tones');
  // A cancelled active worker and a conflicting output must both release the lane.
  const stopped = await submit();
  const conflict = await submit([0, 2]);
  const survivor = await submit([30, 44]);
  assert.equal(conflict.status, 'queued');
  assert.equal(survivor.status, 'queued');
  writeFileSync(conflict.output, 'preserve this file', { flag: 'wx' });
  await page.waitForTimeout(1250);
  await call('jobs.cancel', { id: stopped.id });
  for (let i = 0; i < 200; i++) {
    const { jobs } = await boot();
    const target = job(jobs, survivor);
    if (target.status === 'completed') break;
    assert.notEqual(target.status, 'failed', target.error);
    await page.waitForTimeout(250);
  }
  const { jobs } = await boot();
  assert.equal(job(jobs, stopped).status, 'cancelled');
  assert.equal(job(jobs, conflict).status, 'failed');
  assert.equal(readFileSync(conflict.output, 'utf8'), 'preserve this file');
  assert.equal(job(jobs, survivor).status, 'completed');
  assert.equal(colors(survivor.output), 'B'.repeat(15));
  assert.equal(existsSync(stopped.output), false);
  assert.equal(existsSync(stopped.output + '.rendering.mp4'), false);
  console.log('PASS cancellation and output conflict did not block subsequent jobs');
} finally {
  // An assertion can leave renders active. Dismiss the quit guard in this isolated test only.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 });
  }).catch(() => {});
  await app.close();
}

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import { newClip, splitOperations, detachAudioFromClipOperations } from '../src/core/project';
import { freezeFrameOperations } from '../src/core/nle';
import type { EditOperation, Job, ProjectEnvelope } from '../src/core/types';

const dir = mkdtempSync(join(tmpdir(), 'cocraft-creator-'));
console.log('Isolated creator acceptance', dir);
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
const evidence = resolve('docs/reviews/2026-12-12-v0.6/evidence');
const ffmpeg = existsSync('/opt/homebrew/bin/ffmpeg')
  ? '/opt/homebrew/bin/ffmpeg'
  : resolve('node_modules/@remotion/compositor-darwin-arm64/ffmpeg');
let app: ElectronApplication;
let page: Page;
const call = <T>(method: string, payload?: unknown) =>
  page.evaluate(([key, arg]) => window.cocraft.call<T>(key as string, arg), [method, payload]);
const boot = () => call<{ current: ProjectEnvelope; jobs: Job[] }>('boot');
async function launch() {
  app = await _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...process.env, COCRAFT_DATA_DIR: dir },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => console.error('page error', e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.create-canvas-viewport').waitFor();
}
const textCard = () => page.getByLabel('画布文本内容').first();
const edit = async (operations: EditOperation[]) => {
  const { project } = (await boot()).current;
  return (
    await call<ProjectEnvelope>('project.edit', {
      name: '验收',
      projectId: project.id,
      baseRevision: project.revision,
      operations,
    })
  ).project.sequences[0];
};
async function exportMovie(id: string, ui = false) {
  const before = (await boot()).jobs.map((j) => j.id);
  if (ui) {
    await page.locator('.export-button').click();
    await page.getByText(/60 帧（含/).waitFor();
    await page.getByRole('button', { name: '导出成片', exact: true }).click();
  } else await call('export.start', { sequenceId: id, scale: 0.5 });
  for (let i = 0; i < 400; i++) {
    await page.waitForTimeout(500);
    const job = (await boot()).jobs.find((j) => j.type === 'export' && !before.includes(j.id));
    if (!job || job.status === 'queued' || job.status === 'running') continue;
    assert.equal(job.status, 'completed', job.error);
    return job.output!;
  }
  throw new Error('export timeout');
}
function check(file: string, colors: string, tones: number[]) {
  const decode = (args: string[]) =>
    execFileSync(ffmpeg, ['-loglevel', 'error', '-i', file, ...args, '-'], { maxBuffer: 32e6 });
  const rgb = decode(['-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo']);
  let text = '';
  for (let i = 0; i < rgb.length; i += 3) {
    const pixel = Array.from(rgb.subarray(i, i + 3));
    text += 'RGB'[pixel.indexOf(Math.max(...pixel))];
  }
  assert.equal(text.length, colors.length);
  const diffs = [...text].flatMap((c, i) => (c === colors[i] ? [] : [i + ':' + colors[i] + '→' + c]));
  assert.deepEqual(diffs.slice(0, 15), [], 'unexpected frame colours ' + diffs.length);
  const pcm = decode(['-ac', '1', '-ar', '48000', '-f', 'f32le']);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  tones.forEach((hz, index) => {
    let crossings = 0;
    const start = index * 48000 + 24000;
    for (let i = start; i < start + 12000; i++) if (samples[i] <= 0 && samples[i + 1] > 0) crossings++;
    assert.ok(Math.abs(hz - crossings * 4) < 15, 'tone at ' + index + 's = ' + crossings * 4);
  });
  console.log('PASS', file, text.length, 'frames', tones);
  return samples;
}
async function speedSweep() {
  const { project } = await call<ProjectEnvelope>('media.import', { paths: [join(evidence, 'source.mp4')] });
  const sequenceId = project.sequences[0].id;
  const id = project.assets[0].id;
  const rates = [
    // rate, source in, visible frames, cut, first colour, second colour, colour switch
    [0.25, 52, 60, 20, 'R', 'B', 32],
    [0.5, 45, 60, 20, 'R', 'B', 30],
    [1, 30, 60, 20, 'R', 'B', 30],
    [1.5, 15, 60, 20, 'R', 'B', 30],
    [2, 60, 60, 20, 'B', 'G', 30],
    [4, 60, 30, 10, 'B', 'G', 15],
  ] as const;
  let colors = '';
  const clips = rates.map(([playbackRate, sourceIn, duration, , a, b, n]) => {
    const clip = {
      ...newClip('video', colors.length, id),
      sourceIn,
      duration,
      props: { playbackRate, animation: 'none' },
    };
    colors += a.repeat(n) + b.repeat(duration - n);
    return clip;
  });
  const seq = await edit(clips.map((clip) => ({ type: 'addClip', sequenceId, clip })));
  const tones = [440, 880, 440, 880, 440, 880, 440, 880, 880, 660, 660];
  const checkSweep = async () => {
    const pcm = check(await exportMovie(sequenceId), colors, tones);
    // A one-frame fade can drop out for ~33 ms even when a longer frequency sample looks correct.
    for (const [i, c] of clips.entries()) {
      const center = ((c.start + rates[i][3]) * 48000) / seq.fps;
      for (let at = center - 2400; at < center + 2400; at += 480) {
        let energy = 0;
        for (let j = at; j < at + 480; j++) energy += pcm[j] ** 2;
        assert.ok(
          Math.sqrt(energy / 480) > 0.04,
          'audio dropout at ' + at / 48000 + 's, rate ' + c.props.playbackRate,
        );
      }
    }
  };
  await checkSweep();
  const split = await edit(clips.flatMap((c, i) => splitOperations(seq, c, c.start + rates[i][3])));
  await checkSweep();
  await edit(split.clips.flatMap((c) => detachAudioFromClipOperations(split, c).operations));
  await checkSweep();
  console.log(
    'PASS 0.25× to 4× with nonzero source offsets, before split, after split and after audio detach',
  );
}

try {
  await launch();
  if (process.argv.includes('--demo')) {
    await page.getByRole('button', { name: '试剪 20 秒样片' }).click();
    await page.locator('.timeline-clip').first().waitFor();
    const rate = page.getByLabel('成片帧率', { exact: true });
    await rate.selectOption('25');
    await page.getByRole('button', { name: '应用 25 fps' }).click();
    await page.getByText('1920 × 1080 · 25 fps', { exact: true }).waitFor();
    const [landscape, portrait] = (await boot()).current.project.sequences;
    assert.equal(landscape.fps, 25);
    assert.equal(portrait.fps, 30);
    assert.deepEqual(
      landscape.clips.filter((c) => c.track === 'visual').map((c) => c.start),
      [0, 120, 225, 375],
    );
    const file = await exportMovie(landscape.id);
    const decode = (args: string[]) =>
      execFileSync(ffmpeg, ['-loglevel', 'error', '-i', file, ...args, '-'], { maxBuffer: 32e6 });
    const thumbnails = decode(['-vf', 'scale=48:27:flags=area,format=gray', '-f', 'rawvideo']);
    const pixels = 48 * 27;
    assert.equal(thumbnails.length, pixels * 500);
    for (const second of [2, 7, 13, 18]) {
      const start = pixels * second * 25;
      const frame = thumbnails.subarray(start, start + pixels);
      assert.ok(Math.max(...frame) - Math.min(...frame) > 60, 'empty shot at ' + second);
    }
    const pcm = decode(['-ac', '1', '-ar', '48000', '-f', 'f32le']);
    const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
    const rms = (sec: number) => {
      const sample = samples.subarray(sec * 48000, (sec + 1) * 48000);
      return Math.sqrt(sample.reduce((a, b) => a + b * b, 0) / sample.length);
    };
    assert.ok(rms(7) > 0.01 && rms(14) < 0.001 && rms(19) > 0.01, 'unexpected phase audio envelope');
    console.log('PASS 20s demo 25 fps, four beats, 500 frames, sound and phase cancellation', file);
  } else if (process.argv.includes('--speeds')) {
    await speedSweep();
  } else {
    await page.screenshot({ path: join(dir, 'start.png') });
    await page.getByLabel('新建脚本文本节点').click();
    await textCard().fill('第一版。');
    for (let i = 0; i < 50; i++) {
      if ((await boot()).current.project.vault?.some((v) => v.textContent === '第一版。')) break;
      await page.waitForTimeout(100);
    }
    assert.equal((await boot()).current.project.vault?.[0]?.textContent, '第一版。');
    console.log('PASS debounce');
    await textCard().fill('第二版。\n电车迎着朝霞，驶向江岸。');
    assert.match(await page.locator('.statusbar').innerText(), /文稿/);
    const exited = app.waitForEvent('close', { timeout: 10000 });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.isVisible())!
        .close(),
    );
    await exited;
    await launch();
    assert.equal(await textCard().inputValue(), '第二版。\n电车迎着朝霞，驶向江岸。');
    console.log('PASS draft survives window close with focus');
    await textCard().fill('第三版。');
    await app.close();
    await launch();
    assert.equal(await textCard().inputValue(), '第三版。');
    console.log('PASS immediate quit');
    const before = (await boot()).current.project;
    const entry = before.vault![0];
    await textCard().fill('手动输入稿');
    await edit([
      { type: 'putVaultItem', item: { ...entry, version: entry.version + 1, textContent: '另一路编辑' } },
    ]);
    await page.getByText('文稿有冲突 · 另存草稿').waitFor();
    assert.equal(await textCard().inputValue(), '手动输入稿');
    await page.getByText('文稿有冲突 · 另存草稿').click();
    await page.getByLabel('画布文本内容').nth(1).waitFor();
    assert.deepEqual(
      (await boot()).current.project.vault!.map((v) => v.textContent).sort(),
      ['手动输入稿', '另一路编辑'].sort(),
    );
    console.log('PASS draft conflict preserved both revisions');
    const { project } = await call<ProjectEnvelope>('media.import', {
      paths: [join(evidence, 'source.mp4')],
    });
    const sequenceId = project.sequences[0].id;
    const src = {
      ...newClip('video', 0, project.assets.find((a) => a.name === 'source.mp4')!.id),
      duration: 90,
      props: { playbackRate: 2 },
    };
    const seq = await edit([{ type: 'addClip', sequenceId, clip: src }]);
    const expected = 'R'.repeat(30) + 'B'.repeat(30) + 'G'.repeat(30);
    await edit(splitOperations(seq, src, 30));
    check(await exportMovie(sequenceId), expected, [440, 880, 660]);
    await call('project.undo');
    await edit(detachAudioFromClipOperations(seq, src).operations);
    await call('project.undo');
    await call('project.redo');
    await app.close();
    await launch();
    const detached = (await boot()).current.project.sequences[0].clips.find((c) => c.track === 'audio');
    assert.equal(detached?.props.playbackRate, 2);
    check(await exportMovie(sequenceId), expected, [440, 880, 660]);
    await call('project.undo');
    const full = await edit([
      {
        type: 'updateClip',
        sequenceId,
        clipId: src.id,
        changes: { duration: 180, props: { playbackRate: 1 } },
      },
      ...['红', '蓝', '绿'].map((label, i) => ({
        type: 'addClip' as const,
        sequenceId,
        clip: { ...newClip('caption', i * 60), duration: 60, props: { text: label } },
      })),
    ]);
    const frozen = await edit(
      freezeFrameOperations(
        full,
        full.clips.find((c) => c.id === src.id)!,
        30,
      ).operations,
    );
    assert.deepEqual(
      frozen.clips.filter((c) => c.track === 'caption').map((c) => c.start),
      [0, 120, 180],
    );
    check(
      await exportMovie(sequenceId),
      'R'.repeat(120) + 'B'.repeat(60) + 'G'.repeat(60),
      [440, 0, 0, 440, 880, 880, 660, 660],
    );
    await call('project.undo');
    await edit([{ type: 'updateSequence', sequenceId, changes: { inFrame: 60, outFrame: 120 } }]);
    await page.getByRole('tab', { name: '剪辑', exact: true }).first().click();
    const play = page.locator('.play-button');
    const tc = page.locator('b[title*=按帧号]');
    await play.waitFor();
    await page.waitForTimeout(800);
    await play.click();
    const samples: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(245);
      samples.push(await tc.innerText());
    }
    await play.click();
    assert.ok(
      samples.every((s) => /^00:0[23]/.test(s)),
      samples.join(', '),
    );
    assert.ok(
      samples.some((s, i) => i > 0 && s < samples[i - 1]),
      'preview loops at the out point',
    );
    console.log('PASS range loop', samples.join(' '));
    check(await exportMovie(sequenceId, true), 'B'.repeat(60), [880, 880]);
    await call('project.undo');
    await page.waitForTimeout(500);
    await page.keyboard.press('Home');
    await page.waitForTimeout(250);
    await play.click();
    await page.waitForTimeout(750);
    assert.match(await tc.innerText(), /^00:0[01]/);
    await play.click();
    console.log('PASS loop cleared on undo');
    const film = await edit(
      Array.from({ length: 4 }, (_, i) =>
        full.clips.map((c) => ({
          type: 'addClip' as const,
          sequenceId,
          clip: { ...c, id: crypto.randomUUID(), start: c.start + 180 * (i + 1) },
        })),
      ).flat(),
    );
    assert.equal(film.clips.filter((c) => c.track === 'caption').length, 15);
    assert.equal(film.inFrame, undefined);
    const movie = await exportMovie(sequenceId);
    check(
      movie,
      ('R'.repeat(60) + 'B'.repeat(60) + 'G'.repeat(60)).repeat(5),
      Array.from({ length: 5 }, () => [440, 440, 880, 880, 660, 660]).flat(),
    );
    console.log('PASS draft, speed, sound, freeze, range & 30s film');
  }
} finally {
  if (page && !page.isClosed()) await page.screenshot({ path: join(dir, 'last.png') }).catch(() => {});
  await app?.close().catch(() => {});
}

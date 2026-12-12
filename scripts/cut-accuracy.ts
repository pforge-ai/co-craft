import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright';
import {
  newClip,
  splitOperations,
  detachAudioFromClipOperations,
  applyOperations,
} from '../src/core/project';
import type { EditOperation, Job, ProjectEnvelope } from '../src/core/types';

const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
const ffmpeg = existsSync('/opt/homebrew/bin/ffmpeg')
  ? '/opt/homebrew/bin/ffmpeg'
  : resolve('node_modules/@remotion/compositor-darwin-arm64/ffmpeg');
function checkDecoded(file: string, fps: number) {
  const decode = (args: string[]) =>
    execFileSync(ffmpeg, ['-v', 'error', '-i', file, ...args, '-'], { maxBuffer: 32e6 });
  const rgb = decode(['-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo']);
  const pcm = decode(['-ac', '1', '-ar', '48000', '-f', 'f32le']);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  assert.equal(rgb.length, 12 * fps * 3);
  let colors = '';
  for (let i = 0; i < rgb.length; i += 3) {
    const [r, g, b] = rgb.subarray(i, i + 3);
    colors += r > b && r > g ? 'R' : b > g ? 'B' : 'G';
  }
  const diffs = [];
  for (let i = 0; i < 3; i++) {
    const a = colors.slice(i * 4 * fps, (i * 4 + 2) * fps),
      b = colors.slice((i * 4 + 2) * fps, (i * 4 + 4) * fps);
    assert.match(a, /^R+B+$/);
    console.log(fps, [0.25, 0.5, 1.5][i], a.indexOf('B'), b.indexOf('B'));
    if (a !== b) diffs.push([a.indexOf('B'), b.indexOf('B')]);
  }
  assert.deepEqual(diffs, [], 'cuts must not change the source picture');
  for (let sec = 0; sec < 12; sec++) {
    const start = 48000 * sec + 23000;
    let crossings = 0;
    for (let i = start; i < start + 12000; i++) if (samples[i] <= 0 && samples[i + 1] > 0) crossings++;
    assert.ok(Math.abs(crossings * 4 - (sec % 2 ? 880 : 440)) < 16, sec + 's: ' + crossings * 4);
  }
  // A 250 ms tone check can miss a very short dip. Compare energy over 15 ms centered on every splice.
  const energy = (t: number) => {
    const at = Math.round(t * 48000);
    return Math.sqrt(samples.subarray(at - 360, at + 360).reduce((sum, x) => sum + x * x, 0) / 720);
  };
  for (const start of [0, 4, 8]) {
    for (const offset of [3, 6, 9]) {
      const t = start + offset / fps;
      const baseline = energy(t),
        cut = energy(t + 2);
      assert.ok(
        baseline > 0.01 && Math.abs(cut / baseline - 1) < 0.08,
        'level changed near cut at ' + (t + 2) + 's',
      );
    }
  }
  console.log('PASS', fps, 'fps', 12 * fps, 'frames', file);
}

// A saved pair can be decoded again without launching Electron or creating a project.
if (process.argv[2] === '--check') {
  const fps = Number(process.argv[3]);
  assert.ok(Number.isSafeInteger(fps) && fps > 0 && process.argv[4], 'use --check <fps> <file.mp4>');
  checkDecoded(resolve(process.argv[4]), fps);
} else {
  const root = mkdtempSync(join(tmpdir(), 'cocraft-cuts-'));
  console.log('Cut accuracy', root);
  const app = await _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...process.env, COCRAFT_DATA_DIR: root },
  });
  try {
    const page = await app.firstWindow();
    await page.locator('.create-canvas-viewport').waitFor();
    const call = <T>(key: string, arg?: unknown) =>
      page.evaluate(([k, v]) => window.cocraft.call<T>(k as string, v), [key, arg]);
    const boot = () => call<{ current: ProjectEnvelope; jobs: Job[] }>('boot');
    const { project } = await call<ProjectEnvelope>('media.import', {
      paths: [resolve('docs/reviews/2026-12-12-v0.6/evidence/source.mp4')],
    });
    const assetId = project.assets[0].id;
    const sequenceId = project.sequences[0].id;
    for (const fps of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [24, 25, 30, 50, 60]) {
      const base = (await boot()).current.project;
      const operations: EditOperation[] = [
        ...base.sequences[0].clips.map((c) => ({ type: 'deleteClip' as const, sequenceId, clipId: c.id })),
        { type: 'updateSequence', sequenceId, changes: { fps, width: 480, height: 270 } },
      ];
      // Each two-second reference is followed by the same source split at three odd offsets.
      for (const [index, rate] of [0.25, 0.5, 1.5].entries()) {
        for (const cut of [false, true]) {
          const start = (index * 4 + (cut ? 2 : 0)) * fps;
          const clip = {
            ...newClip('video', start, assetId),
            duration: 2 * fps,
            sourceIn: 2 * fps - Math.floor(fps * rate),
            props: { playbackRate: rate, animation: 'none', fadeIn: 0, fadeOut: 0 },
          };
          operations.push({ type: 'addClip', sequenceId, clip });
          if (!cut) continue;
          let right = clip;
          for (const offset of [3, 6, 9]) {
            const split = splitOperations({ ...base.sequences[0], fps }, right, start + offset);
            operations.push(...split);
            if (split[1].type !== 'addClip') throw Error('unexpected split');
            right = split[1].clip as typeof clip;
          }
        }
      }
      const s = applyOperations(base, operations).sequences[0];
      operations.push(
        ...s.clips
          .filter((c) => c.start >= 6 * fps && c.start < 8 * fps)
          .flatMap((c) => detachAudioFromClipOperations(s, c).operations),
      );
      await call('project.edit', {
        name: '变速精度复核',
        projectId: base.id,
        baseRevision: base.revision,
        operations,
      });
      const job = await call<Job>('export.start', { sequenceId, scale: 1 });
      let file = '';
      for (let i = 0; i < 500; i++) {
        await page.waitForTimeout(400);
        const result = (await boot()).jobs.find((j) => j.id === job.id);
        if (result?.status === 'failed') throw Error(result.error);
        if (result?.status === 'completed') {
          file = result.output!;
          break;
        }
      }
      assert.ok(file);
      checkDecoded(file, fps);
    }
  } finally {
    await app.close();
  }
}

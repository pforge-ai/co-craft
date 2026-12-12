// macOS. Compare identical visible windows. CPU is seconds of process time per wall second (100% = one core).
import { _electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'cocraft-canvas-perf-'));
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
const observing = process.argv.includes('--observe');
const launch = () =>
  _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...process.env, COCRAFT_DATA_DIR: root },
  });
function processTimes(parent) {
  const values = new Map();
  for (const line of execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,time='], { encoding: 'utf8' })
    .trim()
    .split('\n')) {
    const [pid, ppid, stamp] = line.trim().split(/\s+/);
    if (+pid !== parent && +ppid !== parent) continue;
    values.set(
      pid,
      stamp.split(':').reduce((n, t) => n * 60 + Number(t), 0),
    );
  }
  return values;
}
const app = await launch();
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.locator('.create-canvas-viewport').waitFor();
  await page.setViewportSize({ width: 1439, height: 949 });
  const measure = async (name) => {
    await page.waitForTimeout(1700);
    const parent = app.process().pid;
    const start = processTimes(parent),
      begin = performance.now();
    await page.waitForTimeout(5000);
    const end = processTimes(parent),
      elapsed = performance.now() - begin;
    let cpu = 0;
    for (const [id, time] of end) if (start.has(id)) cpu += time - start.get(id);
    const stats = await page.evaluate(() => ({
      visible: !document.hidden,
      active: document.querySelectorAll('.cc-wire-path.active').length,
      running: document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect.target?.matches('.cc-wire-path')).length,
    }));
    assert.ok(stats.visible);
    console.log(name, { ...stats, cpuPercent: +((cpu * 1e5) / elapsed).toFixed(2) });
    if (name !== 'empty') assert.ok(stats.active > 0);
    if (!observing) assert.equal(stats.running, 0);
  };
  await page.mouse.move(25, 80);
  await measure('empty');
  await page.getByText('试剪 20 秒样片', { exact: true }).click();
  await page.locator('.timeline-clip').first().waitFor();
  await page.waitForTimeout(850);
  await page.getByText('创造', { exact: true }).first().click();
  const first = page.locator('.cc-node.shot').first();
  await first.waitFor();
  await first.click({ force: true });
  await page.mouse.move(25, 80);
  await measure('selected');
  await page.mouse.move(80, 170);
  await measure('selected-again');
  if (!observing) {
    const { project } = await page.evaluate(
      (path) => window.cocraft.call('media.import', { paths: [path] }),
      resolve('docs/reviews/2026-12-12-v0.6/evidence/source.mp4'),
    );
    const s = project.sequences[0],
      video = project.assets.find((a) => a.kind === 'video');
    const clip = s.clips.find((c) => c.kind === 'image');
    await page.evaluate((opts) => window.cocraft.call('project.edit', opts), {
      name: '测试悬停',
      projectId: project.id,
      baseRevision: project.revision,
      operations: [
        {
          type: 'updateClip',
          clipId: clip.id,
          sequenceId: s.id,
          changes: { kind: 'video', assetId: video.id },
        },
      ],
    });
    await page.waitForTimeout(700);
    const thumb = first.locator('.cc-shot-thumb');
    const playing = thumb.locator('video');
    await thumb.hover({ force: true });
    assert.equal(await playing.count(), 0);
    await page.mouse.move(25, 80);
    await page.waitForTimeout(280);
    assert.equal(await playing.count(), 0);
    await thumb.hover({ force: true });
    await playing.waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('.cc-shot-thumb video')?.currentTime > 0.08);
    await playing.waitFor({ state: 'detached', timeout: 7200 });
    assert.equal(await thumb.locator('img').count(), 1);
    await page.mouse.move(25, 80);
    await thumb.hover({ force: true });
    await playing.waitFor({ state: 'attached' });
    const window = await app.browserWindow(page);
    await window.evaluate((w) => w.hide());
    await playing.waitFor({ state: 'detached', timeout: 3500 });
    console.log('PASS quick pass, one hover preview, poster restoration, and background stop');
  }
} finally {
  await app.close();
}

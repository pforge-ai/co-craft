// Isolated desktop test. Intercept only the native confirmation, exercise the real close and worker paths.
import assert from 'node:assert/strict';
import { _electron } from 'playwright';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const root = mkdtempSync(join(tmpdir(), 'cocraft-recovery-'));
console.log('Recovery test', root);
const original = join(root, 'original.mp4');
const replacement = join(root, 'replacement.mp4');
const sample = resolve('docs/reviews/2026-12-12-v0.6/evidence/source.mp4');
copyFileSync(sample, original);
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'color=c=green:s=320x180:d=6:r=30',
  '-pix_fmt',
  'yuv420p',
  replacement,
]);
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
let app, page;
async function launch() {
  app = await _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...process.env, COCRAFT_DATA_DIR: root },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.locator('.create-canvas-viewport').waitFor();
  await app.evaluate(({ dialog }) => {
    globalThis.prompts = [];
    dialog.showMessageBox = async (_window, opts) => {
      globalThis.prompts.push(opts);
      return { response: globalThis.prompts.length === 1 ? 0 : 1 };
    };
  });
}
const call = (name, payload) =>
  page.evaluate(([method, arg]) => window.cocraft.call(method, arg), [name, payload]);
const jobs = async () => (await call('boot')).jobs;
async function awaitRetry(id) {
  for (let i = 0; i < 280; i++) {
    const job = (await jobs()).find((j) => j.retryOf === id);
    if (job && ['completed', 'failed'].includes(job.status)) return job;
    await page.waitForTimeout(250);
  }
  throw new Error('retry timeout');
}
try {
  await launch();
  const { project: p } = await call('media.import', { paths: [original], append: true });
  const seq = p.sequences[0];
  const sequenceId = seq.id;
  const running = await call('export.start', { sequenceId, scale: 1 });
  const queued = await call('export.start', { sequenceId, scale: 0.5, frameRange: [65, 79] });
  assert.equal(queued.status, 'queued');
  const { project: latest } = await call('media.relink', { assetId: p.assets[0].id, path: replacement });
  const win = await app.browserWindow(page);
  await win.evaluate((w) => w.close());
  await page.waitForTimeout(120);
  const prompt = await app.evaluate(() => globalThis.prompts[0]);
  assert.equal(prompt.defaultId, 0);
  assert.equal(prompt.cancelId, 0);
  assert.match(prompt.detail, /1 份正在导出，1 份排队中/);
  assert.equal((await jobs()).find((j) => j.id === running.id).status, 'running');
  console.log('PASS keep both tasks after window close');
  const closed = app.waitForEvent('close', { timeout: 12000 });
  await app.evaluate(({ app }) => {
    setTimeout(() => app.quit(), 30);
  });
  await closed;
  app = null;
  await launch();
  const history = await jobs();
  for (const job of [running, queued]) {
    const persisted = history.find((j) => j.id === job.id);
    assert.equal(persisted.status, 'failed');
    assert.equal(persisted.stage, '已中断');
    assert.equal(existsSync(job.output), false);
  }
  assert.equal(
    history.some((j) => j.retryOf),
    false,
  );
  writeFileSync(queued.output, 'preserve', { flag: 'wx' });
  await page.getByLabel('后台作业', { exact: true }).first().click();
  const row = page.locator('.job-item').filter({ hasText: queued.exportLabel });
  await row.getByRole('button', { name: '按 v' + p.revision + ' 重新导出', exact: true }).click();
  await assert.rejects(call('export.retry', { id: queued.id }), /已经在重新导出/);
  const retry = await awaitRetry(queued.id);
  assert.equal(retry.status, 'completed', retry.error);
  assert.deepEqual(retry.exportSettings, queued.exportSettings);
  assert.equal(retry.revision, p.revision);
  assert.equal(readFileSync(queued.output, 'utf8'), 'preserve');
  assert.notEqual(retry.output, queued.output);
  const dims = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'json',
      retry.output,
    ],
    { encoding: 'utf8' },
  );
  const { width, height } = JSON.parse(dims).streams[0];
  assert.deepEqual([width, height], [seq.width / 2, seq.height / 2]);
  const rgb = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    retry.output,
    '-vf',
    'scale=1:1:flags=area,format=rgb24',
    '-f',
    'rawvideo',
    '-',
  ]);
  assert.equal(rgb.length, 15 * 3);
  for (let i = 0; i < rgb.length; i += 3) assert.ok(rgb[i + 2] > 160, 'expected original blue frames');
  const current = (await call('boot')).current.project;
  assert.equal(current.revision, latest.revision);
  assert.equal(current.assets[0].path, latest.assets[0].path);
  console.log(
    'PASS recovered original revision, original blue asset, 15 frames at',
    width,
    height,
    'without changing the green edit',
  );
  copyFileSync(replacement, original);
  await call('export.retry', { id: running.id });
  const changed = await awaitRetry(running.id);
  assert.equal(changed.status, 'failed');
  assert.match(changed.error, /已更改或丢失/);
  assert.equal(existsSync(changed.output), false);
  console.log('PASS changed file at original path blocked');
} finally {
  if (app) {
    await app
      .evaluate(({ dialog }) => {
        dialog.showMessageBox = async () => ({ response: 1 });
      })
      .catch(() => {});
    await app.close().catch(() => {});
  }
}

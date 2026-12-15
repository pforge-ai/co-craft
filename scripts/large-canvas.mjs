// Compare packaged builds with an isolated 100-shot storyboard on macOS.
import { _electron } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root = mkdtempSync(join(tmpdir(), 'cocraft-100-'));
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
const observe = process.argv.includes('--observe');
const start = performance.now();
const app = await _electron.launch({
  executablePath: exe,
  args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain', '--mute-audio'],
  env: { ...process.env, COCRAFT_DATA_DIR: root },
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.locator('.create-canvas-viewport').waitFor();
  await page.setViewportSize({ width: 1280, height: 800 });
  const stats = { readyMs: Math.round(performance.now() - start) };
  const wait = (ms) => page.waitForTimeout(ms);
  const snapshot = async () => ({
    ...(await page.evaluate(() => {
      const m = new DOMMatrix(getComputedStyle(document.querySelector('.cc-world')).transform);
      const nodes = [...document.querySelectorAll('.cc-node.shot')];
      const seen = nodes.filter((n) => {
        const b = n.getBoundingClientRect();
        return b.top < innerHeight && b.bottom > 0 && b.right > 0 && b.left < innerWidth;
      });
      return {
        zoom: m.a,
        x: m.e,
        y: m.f,
        cards: nodes.length,
        visible: seen.length,
        first: seen[0]?.dataset.shotNodeId,
        dom: document.getElementsByTagName('*').length,
      };
    })),
    rssMiB: await app.evaluate(({ app }) =>
      Math.round(app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0) / 1024),
    ),
  });
  const { project } = await page.evaluate(
    (path) => window.cocraft.call('media.import', { paths: [path] }),
    resolve('docs/reviews/2026-12-12-v0.6/evidence/source.mp4'),
  );
  const sequenceId = project.sequences[0].id;
  const operations = Array.from({ length: 100 }, (_, i) => ({
    type: 'addClip',
    sequenceId,
    clip: {
      id: 's' + i,
      kind: 'video',
      track: 'visual',
      start: i * 60,
      duration: 60,
      name: '分镜 ' + (i + 1),
      sourceIn: (i % 3) * 60,
      assetId: project.assets[0].id,
      locked: false,
      props: {},
    },
  }));
  const t0 = performance.now();
  await page.evaluate((data) => window.cocraft.call('project.edit', data), {
    name: '百镜验收',
    projectId: project.id,
    baseRevision: project.revision,
    operations,
  });
  await page.locator('.cc-node.shot').first().waitFor();
  stats.firstCardMs = Math.round(performance.now() - t0);
  await page.mouse.move(20, 80);
  await wait(1500);
  stats.initial = await snapshot();
  console.log('initial', stats);
  const align = async (x, y) => {
    const m = await snapshot();
    const box = await page.locator('.create-canvas-viewport').boundingBox();
    await page.mouse.move(box.x + 100, box.y + 180);
    await page
      .locator('.create-canvas-viewport')
      .dispatchEvent('wheel', { deltaX: m.x - x, deltaY: m.y - y });
    await wait(550);
  };
  await align(170, -870);
  stats.beforePan = await snapshot();
  console.log('aligned', stats.beforePan);
  assert.equal(stats.beforePan.y, -870);
  assert.equal(stats.beforePan.zoom, 0.35);
  const dev = await page.context().newCDPSession(page);
  await dev.send('Performance.enable');
  const task = async () =>
    (await dev.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const startTask = await task();
  stats.pan = await page.evaluate(async () => {
    const v = document.querySelector('.create-canvas-viewport');
    const intervals = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    let start = await frame(),
      prev = start;
    for (let i = 0; i < 90; i++) {
      v.dispatchEvent(new WheelEvent('wheel', { deltaY: 2, bubbles: true }));
      const now = await frame();
      intervals.push(now - prev);
      prev = now;
    }
    const a = intervals.sort((a, b) => a - b);
    return {
      elapsedMs: Math.round(prev - start),
      p95Ms: Math.round(a[85]),
      over33: a.filter((n) => n > 33.33).length,
    };
  });
  stats.pan.taskMs = Math.round(1000 * ((await task()) - startTask));
  await wait(400);
  stats.afterPan = await snapshot();
  console.log('pan', stats.pan, stats.afterPan);
  assert.ok(Math.abs(stats.afterPan.y - stats.beforePan.y + 180) < 4);
  await page.getByText('串播分镜', { exact: true }).first().click();
  await page.getByLabel('暂停串播', { exact: true }).waitFor();
  const progress = page.getByLabel('串播进度', { exact: true });
  assert.equal(await progress.getAttribute('max'), '5999');
  await wait(2500);
  stats.playFrame = Number(await progress.inputValue());
  assert.ok(stats.playFrame > 30);
  await page.getByLabel('暂停串播', { exact: true }).click();
  await progress.fill('5980');
  await page.locator('[role=tab][aria-label="镜头 100"][aria-selected=true]').waitFor();
  await page
    .frameLocator('iframe[title="分镜合成预览"]')
    .locator('[data-clip-root="s99"] video')
    .first()
    .waitFor();
  await page.getByLabel('关闭串播').click();
  await wait(600);
  stats.closed = await snapshot();
  assert.equal(await page.locator('iframe[title="分镜合成预览"]').count(), 0);

  await align(120, 15);
  const first = page.locator('[data-shot-node-id="s0"]');
  await first.waitFor();
  await first.locator('.cc-shot-thumb').click({ force: true });
  const input = first.locator('.cc-shot-script');
  await input.fill('晚风刚刚好');
  await align(120, -2510);
  const last = page.locator('[data-shot-node-id="s99"]');
  await last.waitFor();
  assert.ok(await input.evaluate((e) => document.activeElement === e));
  assert.equal(await input.inputValue(), '晚风刚刚好');
  await input.blur();
  await page.waitForFunction(async () =>
    (await window.cocraft.call('boot')).current.project.sequences[0].clips.some(
      (c) => c.kind === 'caption' && c.props.text === '晚风刚刚好',
    ),
  );
  await align(120, 15);
  assert.equal(await input.inputValue(), '晚风刚刚好');
  stats.back = await snapshot();
  console.log('RESULT', JSON.stringify(stats));
  if (!observe) {
    assert.equal(stats.initial.first, 's0');
    assert.ok(stats.afterPan.cards < 60);
    assert.equal(stats.beforePan.first, 's30');
    assert.equal(stats.afterPan.first, 's36');
    assert.equal(await last.count(), 0);
    const dragOverCard = async (button, dx) => {
      const pos = await first.locator('.cc-shot-thumb').boundingBox();
      const x = Math.round(pos.x + pos.width / 2),
        y = Math.round(pos.y + pos.height / 2);
      const before = await snapshot();
      await page.mouse.move(x, y);
      await page.mouse.down({ button });
      await page.mouse.move(x + dx, y, { steps: 12 });
      await page.mouse.up({ button });
      await wait(140);
      const after = await snapshot();
      assert.ok(Math.abs(after.x - before.x - dx) < 2, JSON.stringify({ button, dx, before, after }));
      assert.equal(await first.evaluate((n) => n.style.left), saved);
    };
    const saved = await first.evaluate((n) => n.style.left);
    await dragOverCard('middle', 64);
    await page.keyboard.press('h');
    await page.locator('.pan-mode').waitFor();
    await dragOverCard('left', -64);
    await page.keyboard.press('v');
    await page.locator('.select-mode').waitFor();
    const viewport = await page.locator('.create-canvas-viewport').boundingBox();
    const focus = { x: 390, y: 260 };
    const camera = await snapshot();
    await page
      .locator('.create-canvas-viewport')
      .dispatchEvent('wheel', {
        clientX: viewport.x + focus.x,
        clientY: viewport.y + focus.y,
        deltaY: -120,
        ctrlKey: true,
      });
    await wait(200);
    const zoomed = await snapshot();
    assert.ok(zoomed.zoom > camera.zoom);
    for (const axis of ['x', 'y'])
      assert.ok(
        Math.abs((focus[axis] - camera[axis]) / camera.zoom - (focus[axis] - zoomed[axis]) / zoomed.zoom) < 1,
      );
    await page.getByLabel('缩小画布', { exact: true }).click();
    await wait(200);
    assert.equal((await snapshot()).zoom, 0.35);
    console.log('PASS middle drag, hand tool over card and anchored zoom');
  }
  if (process.argv.includes('--cycles')) {
    const menu = page.getByLabel('切换或新建工程', { exact: true });
    const dropdown = page.locator('.project-dropdown');
    const switchTo = async (name) => {
      await menu.click();
      await dropdown.getByText(name, { exact: true }).click();
      await page.waitForFunction(
        (name) => document.querySelector('[aria-label="切换或新建工程"]')?.textContent.includes(name),
        name,
      );
      await wait(500);
    };
    await menu.click();
    await dropdown.getByText('新建空白工程…', { exact: true }).click();
    const name = page.getByLabel('项目名称', { exact: true });
    await name.fill('临时空白工程');
    await name.press('Enter');
    await name.waitFor({ state: 'detached' });
    await wait(450);
    const samples = [];
    for (let i = 0; i < 5; i++) {
      if (i) await switchTo('临时空白工程');
      assert.equal(await page.locator('.cc-node.shot').count(), 0);
      await switchTo(project.name);
      await first.waitFor();
      await page.getByText('串播分镜', { exact: true }).first().click();
      await page.getByLabel('暂停串播', { exact: true }).waitFor();
      await wait(1200);
      assert.ok(Number(await progress.inputValue()) > 10);
      await page.getByLabel('关闭串播').click();
      await wait(600);
      assert.equal(await page.locator('iframe[title="分镜合成预览"]').count(), 0);
      const sample = await snapshot();
      samples.push({ rssMiB: sample.rssMiB, dom: sample.dom, cards: sample.cards });
      console.log('cycle', i + 1, samples.at(-1));
    }
    console.log('CYCLES', JSON.stringify(samples));
  }
} finally {
  await app.close();
}

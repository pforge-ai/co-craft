// Run against a local build, or set COCRAFT_PACKAGED_EXECUTABLE to the app binary.
// Every scenario opens a fresh project. No remote generation is submitted.
import { _electron } from 'playwright';
import path from 'node:path';
import { mkdtempSync, chmodSync, statSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const evidenceDir = mkdtempSync(path.join(tmpdir(), 'cocraft-creator-ui-'));
const media = path.resolve('docs/reviews/2026-12-12-v0.6/evidence/source.mp4');
const exe = process.env.COCRAFT_PACKAGED_EXECUTABLE;
let page, app;
console.log('Screenshots', evidenceDir);
const locator = (q) => page.locator(q),
  textOf = (q) => page.getByText(q, { exact: true }).first(),
  label = (q) => page.getByLabel(q, { exact: true }).first(),
  click = async (q) => (typeof q === 'string' ? textOf(q).click() : q.click()),
  wait = (ms) => page.waitForTimeout(ms),
  capture = async (n) => {
    await wait(300);
    await page.screenshot({ path: evidenceDir + '/' + n + '.png', scale: 'css' });
  },
  boot = async () => (await page.evaluate(() => window.cocraft.call('boot'))).current.project,
  size = async (w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await wait(320);
  },
  pick = async (file) =>
    await app.evaluate(
      ({ dialog }, file) => (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })),
      file,
    );
const tests = {
  draft: async () => {
    await click(label('新建脚本文本节点'));
    const editor = label('画布文本内容');
    await editor.fill('上一稿');
    await wait(900);
    assert.equal((await boot()).vault[0].textContent, '上一稿');
    const dev = await page.context().newCDPSession(page);
    await editor.press('End');
    await dev.send('Input.imeSetComposition', { text: 'yun jing', selectionStart: 8, selectionEnd: 8 });
    await wait(850);
    assert.match(await editor.inputValue(), /yun jing/);
    assert.equal((await boot()).vault[0].textContent, '上一稿');
    await dev.send('Input.insertText', { text: '运镜' });
    await dev.detach();
    await wait(850);
    assert.equal((await boot()).vault[0].textContent, '上一稿运镜');
    console.log('PASS Chromium IME, preedit stays local and conversion saves');
    const root = await page.evaluate(async () => (await window.cocraft.call('boot')).current.path);
    const folder = realpathSync(path.join(root, '.cocraft', 'revisions'));
    assert.ok(
      folder.startsWith(realpathSync(evidenceDir) + path.sep),
      'only modify this isolated temporary project',
    );
    const mode = statSync(folder).mode & 0o777;
    try {
      chmodSync(folder, 0o500);
      await editor.fill('恢复写入后要保留的镜头稿');
      await textOf('文稿未保存 · 重试').waitFor();
      assert.equal((await boot()).vault[0].textContent, '上一稿运镜');
      assert.equal(await editor.inputValue(), '恢复写入后要保留的镜头稿');
    } finally {
      chmodSync(folder, mode);
    }
    await click('文稿未保存 · 重试');
    await wait(600);
    assert.equal((await boot()).vault[0].textContent, '恢复写入后要保留的镜头稿');
    await page.reload();
    await editor.waitFor();
    assert.equal(await editor.inputValue(), '恢复写入后要保留的镜头稿');
    console.log('PASS snapshot write failure, retry, reload preserves text');
  },
  branch: async () => {
    await pick(media);
    await click('导入剪辑');
    await locator('.timeline-clip').first().waitFor();
    await wait(700);
    const project = await boot(),
      main = project.sequences[0];
    const edit = async (project, operations) =>
      page.evaluate((options) => window.cocraft.call('project.edit', options), {
        projectId: project.id,
        baseRevision: project.revision,
        name: '试剪',
        operations,
      });
    const { project: branched } = await edit(project, [
      {
        type: 'forkSequenceBranch',
        sourceSequenceId: main.id,
        branchName: '试剪版',
        newSequenceId: 'trial',
        preserveLocks: true,
      },
    ]);
    const trial = branched.sequences.find((s) => s.id === 'trial');
    await wait(650);
    await edit(await boot(), [
      {
        type: 'updateClip',
        sequenceId: trial.id,
        clipId: trial.clips[0].id,
        changes: { duration: 120, name: '列车试剪' },
      },
    ]);
    await wait(640);
    await label('当前成片分支').selectOption('trial');
    await click(locator('.right-tabs').getByRole('button', { name: 'Agent', exact: true }));
    await wait(350);
    await click(locator('.trial-review summary'));
    await capture('branch-actions');
    console.log(await locator('.trial-review').innerText());
    await click('播放试剪');
    await wait(1300);
    const tc = await locator('b[title*=按帧号]').innerText();
    console.log('playing', tc);
    assert.notEqual(tc, '00:00.00');
    await click(locator('.play-button'));
    await click('另存版本');
    await wait(790);
    const c = await boot();
    assert.equal(c.sequences.length, 3);
    const copied = c.sequences.find((s) => s.parentSequenceId === 'trial');
    assert.equal(copied.clips[0].duration, 120);
    if (!(await textOf('采用为主片').isVisible())) await click(locator('.trial-review summary'));
    await click('采用为主片');
    await wait(700);
    const adopted = await boot();
    assert.ok(adopted.sequences.find((s) => s.id === copied.id).isMainBranch);
    assert.equal(adopted.sequences[0].clips[0].duration, 180);
    await page.keyboard.press('Meta+z');
    await wait(900);
    const undone = await boot();
    assert.ok(!undone.sequences.find((s) => s.id === copied.id).isMainBranch);
    console.log('PASS preview, copy, promote and undo');
  },

  starter: async () => {
    await size(1080, 720);
    const input = label('悬浮 Agent 指令输入');
    await capture('starter');
    await input.fill('/');
    assert.equal(await locator('.cc-omni-send').isDisabled(), true);
    await input.press('Enter');
    assert.equal(await input.inputValue(), '/');
    await input.press('ArrowUp');
    await input.press('ArrowUp');
    assert.match(await locator('.cc-slash-item[aria-selected=true]').innerText(), /脚本文本卡/);
    await capture('commands');
    await input.press('Escape');
    assert.equal(await locator('.cc-slash-item').count(), 0);
    await input.fill('/文本');
    await input.press('Enter');
    await label('画布文本内容').waitFor();
    await input.fill('/生成视频');
    await click(locator('.cc-slash-item'));
    await wait(800);
    assert.equal((await boot()).canvasGenerators.length, 1);
    assert.equal(await input.inputValue(), '');
    console.log('PASS slash discovery, keyboard, dismiss, and click');
  },
  demo: async () => {
    await size(1080, 720);
    const initial = await boot();
    await label('悬浮 Agent 指令输入').fill('留给原工程的想法');
    await click('试剪 20 秒样片');
    await locator('.timeline-clip').first().waitFor();
    await wait(750);
    const p = await boot();
    assert.notEqual(p.id, initial.id);
    assert.equal(p.sequences.length, 2);
    assert.equal(p.sequences[0].clips.find((c) => c.kind === 'audio').duration, 600);
    await page.keyboard.press('Space');
    await wait(1720);
    await capture('demo');
    await page.keyboard.press('Space');
    assert.notEqual(await locator('b[title*=按帧号]').innerText(), '00:00.00');
    await click(label('切换或新建工程'));
    await click(locator('.project-dropdown').getByText(initial.name, { exact: true }));

    await label('悬浮 Agent 指令输入').waitFor();
    assert.equal((await boot()).id, initial.id);
    assert.equal(await label('悬浮 Agent 指令输入').inputValue(), '留给原工程的想法');
    console.log('PASS local sample and return to unsent idea');
  },
  fps: async () => {
    await size(1080, 720);
    await pick(media);
    await click('导入剪辑');
    await locator('.timeline-clip').first().waitFor();
    await wait(650);
    const counter = locator('b[title*=按帧号]');
    await click(counter);
    await page.keyboard.press('Meta+a');
    await page.keyboard.type('60f');
    await page.keyboard.press('Enter');
    await wait(450);
    assert.equal(await counter.innerText(), '00:02.00');
    if (await textOf('← 画布设置').isVisible()) await click('← 画布设置');
    await label('成片帧率').selectOption('25');
    await capture('fps');
    await click('应用 25 fps');
    await wait(800);
    const converted = (await boot()).sequences[0];
    assert.equal(converted.fps, 25);
    assert.equal(converted.clips[0].duration, 150);
    assert.equal(await counter.innerText(), '00:02.00');
    await page.keyboard.press('Meta+z');
    await wait(850);
    const original = (await boot()).sequences[0];
    assert.equal(original.fps, 30);
    assert.equal(original.clips[0].duration, 180);
    assert.equal(await counter.innerText(), '00:02.00');
    console.log('PASS frame rate edit and undo with stable timecode');
  },
  playback: async () => {
    await size(1080, 720);
    const { project } = await page.evaluate(
      (path) => window.cocraft.call('media.import', { paths: [path] }),
      media,
    );
    const id = project.assets[0].id,
      sequenceId = project.sequences[0].id;
    const clip = (id, kind, track, start, duration, props = {}) => ({
      id,
      kind,
      track,
      start,
      duration,
      name: id,
      props,
      sourceIn: 0,
      locked: false,
    });
    const shots = Array.from({ length: 36 }, (_, i) => ({
      ...clip('镜头' + i, 'video', 'visual', i === 0 ? 0 : 90 + (i - 1) * 30, i === 0 ? 90 : 30, {
        playbackRate: i === 0 ? 0.5 : 1,
      }),
      assetId: id,
      sourceIn: i === 0 ? 45 : 0,
    }));
    const clips = [
      ...shots,
      {
        ...clip('配乐', 'audio', 'audio', 0, 150, { volume: 0.2 }),
        assetId: id,
        audioAttachMode: 'timeline',
      },
      clip('上层标题', 'title', 'overlay', 0, 90, {
        text: '候车厅',
        position: 'top',
        fontSize: 64,
        animation: 'none',
      }),
      clip('字幕', 'caption', 'caption', 30, 50, { text: '列车驶入站台', fontSize: 54, animation: 'none' }),
    ];
    await page.evaluate((opts) => window.cocraft.call('project.edit', opts), {
      name: '复合分镜',
      projectId: project.id,
      baseRevision: project.revision,
      operations: [
        { type: 'updateSequence', sequenceId, changes: { inFrame: 120, outFrame: 160 } },
        ...clips.map((clip) => ({ type: 'addClip', sequenceId, clip })),
      ],
    });
    await wait(900);
    await click('串播分镜');
    const modal = locator('.cc-animatic-modal');
    const stage = page.frameLocator('iframe[title="分镜合成预览"]');
    await label('暂停串播').waitFor({ timeout: 15000 });
    await wait(420);
    await click(label('暂停串播'));
    const progress = label('串播进度');
    const point = async (frame) => {
      await progress.fill(String(frame));
      await wait(400);
      assert.equal(Number(await progress.inputValue()), frame);
    };
    assert.equal(await progress.getAttribute('max'), '1139');
    await point(60);
    await stage.getByText('列车驶入站台').first().waitFor();
    await stage.getByText('候车厅').first().waitFor();
    const video = stage.locator('[data-clip-root="镜头0"] video').first();
    await video.waitFor();
    const info = await video.evaluate((v) => [v.currentTime, v.playbackRate]);
    assert.ok(Math.abs(info[0] - 2.5) < 0.18, JSON.stringify(info));
    assert.equal(info[1], 0.5);
    assert.ok((await stage.locator('audio').count()) > 0);
    await capture('playback');
    await click(modal.getByLabel('下一镜头'));
    await wait(200);
    assert.equal(Number(await progress.inputValue()), 90);
    await point(1120);
    const last = modal.getByRole('tab', { name: '镜头 36', exact: true });
    assert.equal(await last.getAttribute('aria-selected'), 'true');
    const box = await last.boundingBox();
    assert.ok(box.x > 0 && box.x + box.width < 1080);
    await capture('playback-end');
    await point(60);
    await page.keyboard.press('Shift+ArrowRight');
    await wait(230);
    assert.equal(Number(await progress.inputValue()), 61);
    await click(modal.getByText('去精剪', { exact: true }));
    await wait(600);
    assert.equal((await boot()).sequences[0].inFrame, 120);
    assert.equal(await locator('b[title*=按帧号]').innerText(), '00:02.03');
    console.log('PASS 36 shots, pinned timeline, speed, audio, caption, overlay and precise handoff', info);
  },
  single: async () => {
    await size(1080, 720);
    const { project } = await page.evaluate(
      (source) => window.cocraft.call('media.import', { paths: [source] }),
      media,
    );
    const asset = project.assets[0];
    const sequenceId = project.sequences[0].id;
    const candidate = {
      id: 'gen-result',
      use: 'video',
      action: 'text-to-video',
      prompt: '本地回片',
      inputs: [],
      params: {},
      outputAssetIds: [asset.id],
      updatedAt: new Date().toISOString(),
    };
    const shots = [
      { start: 0, duration: 60, locked: true },
      { start: 60, duration: 210, locked: false },
      { start: 270, duration: 90, locked: false },
    ].map((entry, i) => ({
      type: 'addClip',
      sequenceId,
      clip: {
        id: 'test-shot-' + i,
        name: '主画面 ' + i,
        kind: 'shape',
        track: 'visual',
        sourceIn: 0,
        props: {},
        ...entry,
      },
    }));
    const caption = {
      id: 'test-caption',
      start: 285,
      duration: 45,
      locked: false,
      name: '字幕',
      kind: 'caption',
      track: 'caption',
      sourceIn: 0,
      props: { text: '保留这句字幕' },
    };
    await page.evaluate((options) => window.cocraft.call('project.edit', options), {
      projectId: project.id,
      baseRevision: project.revision,
      name: '测试单条回片',
      operations: [
        { type: 'updateProject', changes: { canvasGenerators: [candidate] } },
        ...shots,
        { type: 'addClip', sequenceId, clip: caption },
      ],
    });
    await wait(750);
    await click('查看结果');
    assert.equal(await locator('.compare-frame video').count(), 1);
    const dest = label('放入分镜');
    const blocked = await dest.locator('option:disabled').allTextContents();
    assert.equal(blocked.length, 2);
    assert.match(blocked[0], /锁定/);
    assert.match(blocked[1], /偏短/);
    await dest.selectOption('test-shot-2');
    await textOf('取前 3 秒，保留原版、镜头时长和字幕').waitFor();
    await click('采用并保留原版');
    await wait(750);
    const after = (await boot()).sequences[0].clips;
    assert.equal(after.find((c) => c.id === 'test-shot-2').assetId, asset.id);
    assert.equal(after.find((c) => c.id === 'test-shot-2').duration, 90);
    assert.equal(after.find((c) => c.id === 'test-shot-2').takes.length, 2);
    assert.equal(after.find((c) => c.id === caption.id).start, 285);
    assert.equal(after.find((c) => c.id === caption.id).props.text, caption.props.text);
    console.log('PASS single result, locked and short targets, retain caption and duration');
  },
  compare: async () => {
    const { project } = await page.evaluate(
      (paths) => window.cocraft.call('media.import', { paths }),
      [media, path.join(path.dirname(media), 'v11.mp4')],
    );
    const sequenceId = project.sequences[0].id,
      clip = {
        id: 'visual',
        track: 'visual',
        kind: 'video',
        name: '测试镜头',
        duration: 90,
        sourceIn: 0,
        layer: 0,
        start: 0,
        locked: false,
        props: {},
        assetId: project.assets[0].id,
      };
    await page.evaluate((options) => window.cocraft.call('project.edit', options), {
      projectId: project.id,
      name: '测试',
      baseRevision: project.revision,
      operations: [
        { type: 'addClip', sequenceId, clip },
        {
          type: 'addClipTake',
          clipId: 'visual',
          sequenceId,
          activate: false,
          take: {
            id: 'alt',
            label: '第二版',
            kind: 'video',
            sourceIn: 0,
            assetId: project.assets[1].id,
            props: {},
            createdAt: new Date().toISOString(),
          },
        },
      ],
    });
    await wait(800);
    await click(locator('.cc-node.shot').first());
    await click(locator('.cc-takes button').first());
    await click('同步播放');
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.compare-frame video')).every((v) => v.currentTime > 0.45),
    );
    const times = await locator('.compare-frame video').evaluateAll((els) => els.map((el) => el.currentTime));
    console.log(times);
    assert.ok(times.length === 2 && times[0] > 0.3 && Math.abs(times[0] - times[1]) < 0.1);
    await capture('comparison');
    await click(locator('.compare-controls button'));
    await click('采用此版本');
    await wait(500);
    const done = await boot();
    assert.equal(done.sequences[0].clips[0].activeTakeId, 'alt');
    console.log('PASS adoption');
  },

  studio: async () => {
    await size(1080, 720);
    await click('3D 导演棚');
    await wait(1500);
    await click('推轨运镜');
    await wait(550);
    await capture('small-stage');
    const base = (await boot()).revision;
    await label('试播运镜').selectOption('orbit');
    await wait(1400);
    await capture('trial-camera');
    assert.doesNotMatch(await locator('.sds-tc').innerText(), /· f0$/);
    assert.equal((await boot()).revision, base);
    await click('取消试播');
    await click(label('切换镜头属性栏'));
    await wait(280);
    assert.ok((await label('镜头名称').boundingBox()).width > 120);
    await capture('new-inspector');
    await click(locator('.sds-top-right .primary'));
    await textOf('用刚录的运镜生成视频').waitFor({ timeout: 80000 });
    await capture('recorded');
    await click('用刚录的运镜生成视频');
    await wait(1300);
    await capture('new-card');
    const now = await boot();
    assert.ok(now.canvasGenerators[0].inputs.some((i) => i.slot === 'ref-video'));
    console.log('PASS', now.assets[0].duration);
  },
  models: async () => {
    await click('配置模型');
    await click('阿里百炼 · HappyWan');
    await label('百炼业务空间 ID').fill('ws-test-demo');
    await label('快速配置 API Key').fill('fixture-only');
    await click('保存视频配置');
    await wait(600);
    await click('Sand AI · Magi');
    await label('快速配置 API Key').fill('fixture-only');
    await click('跳过验证仅保存');
    await wait(600);
    await click('立即回到画布开始创作');
    await label('悬浮 Agent 指令输入').fill('窗外飘着雪');
    await click('生成视频');
    await wait(600);
    await label('按创作意图选模型').selectOption({ label: '快速预览' });
    await wait(480);
    assert.equal(await label('清晰度').inputValue(), '480P');
    assert.equal(await locator('.video-estimate').innerText(), '预估 ¥1.50');
    await capture('quick');
    await label('按创作意图选模型').selectOption({ label: '高画质' });
    await wait(480);
    assert.equal(await label('清晰度').inputValue(), '1080P');
    assert.equal(await locator('.video-estimate').innerText(), '预估 ¥6.00');
    await capture('high');
    await click('×3');
    await wait(350);
    assert.equal(await locator('.video-estimate').innerText(), '预估 ¥18.00');
    await label('视频时长').selectOption('-1');
    await wait(350);
    assert.equal(await locator('.video-estimate').innerText(), '预估 ¥7.20–162.00');
    await click(locator('.creator-video-plan summary'));
    await capture('estimate');
    assert.ok(
      await locator('.cc-gen-run-btn').evaluate((el) => {
        const b = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      }),
      'expanded estimate must not hide the generate action',
    );
    await click(locator('.creator-video-plan summary'));
    await click('高级');
    await wait(500);
    await capture('advanced');
  },

  script: async () => {
    await label('悬浮 Agent 指令输入').fill('清晨列车经过。\n街灯熄灭。\n书店开门了。');
    await click('写剧本');
    await label('画布文本内容').waitFor();
    await click('拆为分镜序列');
    await wait(600);
    await capture('script');
    const shots = locator('.cc-node.shot');
    assert.equal(await shots.count(), 3);
    const third = await shots.last().boundingBox();
    assert.ok(third && third.x + third.width <= 1280);
    assert.equal(await locator('.cc-wire-pill').count(), 0);
    let before = (await boot()).sequences[0].clips;
    await label('画布文本内容').fill('傍晚列车经过。\n街灯熄灭。\n书店开门了。');
    await click('拆为分镜序列');
    await capture('script-update');
    await click('更新 1 镜');
    await wait(490);
    let after = (await boot()).sequences[0].clips;
    assert.deepEqual(
      after.map((c) => [c.id, c.duration]),
      before.map((c) => [c.id, c.duration]),
    );
    assert.ok(after[1].props.text.includes('傍晚'));
    await click(locator('.export-button'));
    await textOf('导出分镜草稿').waitFor();
    await capture('script-export');
    await click('去补画面');
    await wait(400);
    await capture('clip-target');
    console.log('PASS script update, draft preflight');
  },
  import: async () => {
    await pick(media);
    await click('导入剪辑');
    await locator('.timeline-clip').first().waitFor();
    console.log((await boot()).sequences[0].clips.map((c) => c.duration));
    await capture('import');
    assert.equal((await boot()).sequences[0].clips[0].duration, 180);
  },
  video: async () => {
    await label('悬浮 Agent 指令输入').fill('缓慢推向江边的一叶小舟');
    await click('生成视频');
    await wait(700);
    await capture('video');
    await click('选择/配置模型');
    await label('快速配置 API Key').waitFor();
    await capture('video-setup');
    assert.ok((await boot()).canvasGenerators[0].prompt.includes('江边'));
  },
};

const selected = process.argv.slice(2);
for (const scenario of selected.length ? selected : Object.keys(tests)) {
  if (!Object.hasOwn(tests, scenario)) throw new Error('Unknown case: ' + scenario);
  app = await _electron.launch({
    executablePath: exe,
    args: [...(exe ? [] : [process.cwd()]), '--use-mock-keychain'],
    env: { ...process.env, COCRAFT_DATA_DIR: path.join(evidenceDir, scenario) },
  });
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await locator('.create-canvas-viewport').waitFor();
    await size(1280, 800);
    await tests[scenario]();
    assert.deepEqual(errors, []);
    console.log('PASS', scenario);
  } catch (e) {
    await capture(scenario + '-error').catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
}

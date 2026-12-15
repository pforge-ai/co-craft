# CoCraft

CoCraft 是一款面向 Apple Silicon macOS 的 **「3D 导演控镜 + 可编程创造 + AI 分镜资产 + 专业多轨剪辑」** 一体化桌面创作工作台（`[创造 | 剪辑]` 双模 + 独立全屏「3D 导演棚」）。你可以直接在点阵无限画布、3D 导演棚和专业多轨时间线上创作，也可以让内置编码 Agent 或外部 MCP 客户端设计画面、调用多云全模态模型、读写项目文件并发布可撤销的剪辑。

本地开发版为 **0.6.2-alpha.1**，最近发布版为 [0.6.1](https://github.com/pforge-ai/co-craft/releases/tag/v0.6.1)。参见[创作者体验清单与逐项验收记录](docs/CREATOR-ACCEPTANCE.md)。

## 直接体验

退出旧版后打开 CoCraft。当前本机构建产物位于 [Mac 应用](release/0.6/mac-arm64/CoCraft.app)。

- **离线试剪**　在空画布点「试剪 20 秒样片」，会新建独立的《相位之间》横版和竖版工程。空格播放，点片段就能修改。左上角项目名可切回原工程。未发送的输入仅在这次应用会话内按工程保留，要长期保存请点「写剧本」。[查看本机导出的示例](docs/reviews/2026-12-12-v0.6/delivery/phase-25.mp4)。
- **看成片**　在「创造」点「串播分镜」查看合成后的画面、字幕和声音。空格暂停，左右键切镜，Shift 加方向键逐帧检查，点「去精剪」接着改。串播覆盖整片，剪辑台仍保留 I/O 选段。
- **调整帧率**　在「剪辑 → 属性 → 画布设置」选 24、25、30、50 或 60 fps，确认应用。片段边界、关键帧与标记按时间换算，不能保留的超短片段会得到提示。⌘Z 撤销。需要转回原帧率时优先撤销，以免多次舍入。
- **写剧本**。在空画布输入几行对白，点「写剧本」后从文本卡拆镜。改稿后再次拆镜，先确认变更，再更新对应镜头或追加独立的一组。占位画面可导出分镜草稿。
- **导入剪辑**。选好本地媒体即加入时间线，空格播放。按 U 仅导入素材。⌘B 分割，F 插入定格，⌘L 锁定，J/K/L 控制播放。按 I 和 O 选择范围，出点所在帧属于下一段。
- **移动画布**　按 H 或按住空格拖动画布，按 V 回到选择工具。也可以按住鼠标中键从镜头卡上拖动。按住 ⌘ 或 Ctrl 滚轮缩放时，光标下的画面保持原位。
- **后台导出**　可以连续提交多份成片，按顺序渲染。点右上角「后台作业」查看版本、整片时长或选段起止时间，可取消等待中的任务。提交后继续编辑不会改动已经排队的成片。
- **恢复导出**　关闭窗口时若有未完成的 MP4 导出，默认留下继续导出。如果选择中断，重开原工程后在「后台作业」点「按 v… 重新导出」。从原版本、选段和尺寸重新渲染，在工程的 `exports` 目录写入新文件。旧版作业没有记录完整参数，需要手动导出。
- **生成视频**。输入想法后先建卡，可按创作意图选模型或手选，展开摘要核对上传素材、参数和费用预估。生成后点「查看结果」或「对比画面」，可单独看完、切换试听、加入分镜或保留原版采用新画面。视频生成需要另行配置服务。配置、选模型和试播运镜都不会提交生成任务。
- **3D 导演棚**。选动态镜头试播运镜，采用后录制。点击「用刚录的运镜生成视频」带入预演。画布还保留「动态图解」「角色设定」和键入 `/` 打开快捷指令的入口。用上下键选择，回车执行，Esc 收起。
- **Agent 试剪**。指定要修改的片段，开启范围限制，点「新版本试剪」再发送。可查看差异、播放试剪、回到原版、另存或采用。
- **配置 AI 服务**。打开「设置 → 快速配置」，按需要添加千问、火山方舟、MiniMax、DeepSeek、OpenAI 或本机 Ollama。视频生成可单独添加 **Sand AI · Magi 2** 或 **阿里百炼 · HappyWan**。前者使用组织密钥，后者需要业务空间 ID、地域和对应密钥。详见[模型服务与验证范围](docs/MODEL-SERVICES.md)。
- **创造画布 & 3D 导演棚**：在无限画布串联文本、演员声纹、设定多状态变体、原位 AI 工坊卡（支持多图融合、首尾帧、动作迁移、换人与对口型）、3D 空间摄影棚与分镜序列；从任意 3D 卡、GLB/3DGS 模型或 TSX 3D 组件一键进入「3D 导演棚」，按 `场景（片场）→ 调度（定机位 / 运镜镜头单）→ 素材（批量拍摄与场景变更重拍）` 组织拍摄。
- **专业剪辑与交付**：支持自由增删命名多轨（视频/声音/字幕）、刀片直切、J/L Cut 音画分离、轨道独奏、片段正下方 1:1 帧对齐贝塞尔关键帧曲线抽屉、成片平行分支（含真 9:16 Auto-Reframe）、内容指纹锁保护重连、导出预检与 H.264/AAC MP4 交付。

[愿景](docs/VISION.md) · [PRD](docs/PRD.md) · [技术架构 v0.6](docs/ARCHITECTURE.md) · [决策记录](docs/DECISIONS.md) · [迭代验收](docs/ROADMAP.md) · [CI 发布指南](docs/RELEASE.md) · [横版样片](artifacts/CoCraft-Phase-Study-1080p.mp4)

## 源码运行

要求 Node.js 22.19+、npm、Apple Silicon Mac（`macOS 13+`，推荐 `macOS 15+`）。

```bash
npm install
npm run build
npm start
```

```bash
npm run dev             # 桌面开发（Vite 热更新 + 自动准备预览与合成 bundle）
npm run test:creator    # 文稿、变速、分离、定格、选段与 30 秒有声样片解码
npm run test:creator -- --speeds  # 6 档速度、非零入点、切分前后和音画分离后的成片检查
npm run test:creator -- --demo    # 从空画布新建横竖双版，横版改 25 fps，导出解码四个段落和声音
npm run test:performance # macOS 可见窗口空闲占用、选中分镜、悬停和后台停止
npm run test:large-canvas -- --cycles # 百镜画布、串播和五轮工程切换
npm run test:export-recovery # 中断后按原版本重导、重连与原文件变化检查，需 FFmpeg 和 FFprobe
npm run test:queue -- --hevc # 在 macOS 用 VideoToolbox 生成 4K HEVC 输入，检查混剪和输出
npm run test:queue       # 本机合成 92 秒变帧率素材，验证混剪、排队和取消，需 FFmpeg
npm run test:cuts       # 五档帧率对比连续切分前后的画面与音调
node scripts/creator-ui.mjs       # 桌面交互，支持追加 starter、demo、fps、playback 等场景名
npm run test:video      # 3D 实录、两家本机协议服务、切换候选和实际导出，需本机 FFmpeg
npm run test:unit       # 核心领域单测（工程/关键帧/3D导演棚/多轨/快速配置/IPC）
npm run smoke           # 工程编辑、锁定、冲突、撤销重做和重开
npm run smoke:agent     # 本地协议夹具驱动真实 Pi SDK 与沙箱边界，不调用付费模型
npm run smoke:models    # 多厂商协议、SSRF 防护、OSS 直传、入库和作业恢复
npm run smoke:mcp       # 内置本地受控 MCP 服务端（0600 鉴权 + 真机预览与导出）
npm run test:redblue    # 固定红蓝片创作者交付信任回归（像素 RGB 与音轨 dB 实测解码）
npm run test:v04        # 打包版全流程端到端验收与真实 MP4 导出
npm run package         # 构建 Apple Silicon .app（输出至 release/0.6/mac-arm64/CoCraft.app）
npm run package:dmg     # 构建 macOS Apple Silicon DMG 安装包（release/0.6/CoCraft-<version>-arm64.dmg）
npm run package:release # Hardened Runtime 签名 + DMG 封装 + Apple Notarization 公证装订
# 推送版本 Tag（如 git tag -a v0.6.1 -m "Release v0.6.1" && git push origin v0.6.1）即可触发 GitHub Actions 自动产出 macOS .dmg Release，详见 docs/RELEASE.md
```

如果 npm 被全局配置为忽略安装脚本，需要执行 `node node_modules/electron/install.js` 安装 Electron 运行时。

## 核心能力全景（v0.6.1）

| 领域 | 当前实现 |
| --- | --- |
| **工程与版本** | 多项目、成片平行分支树（含 9:16/1:1 Auto-Reframe）、原子快照与 O(1) 索引、撤销重做、内容指纹（SHA-256）锁定重连保护 |
| **创造画布** | 无限画布、三段可折叠语义分区、多选编组/折叠卡叠、4 类聚焦/溯源连线、原位 AI 工坊卡与配方（Recipe）、Animatic 串播、`Space` 灯箱 |
| **空间摄影棚与 3D 导演棚** | 2.5D 立体升维、3D 白模 5 场景/6 动作/6 走线、3D 硬件贴屏、`.glb` 骨骼动画、`.spz/.splat/.ksplat/.ply` 原生 WebGL2 3DGS；全屏导演棚三层模型（片场/镜头单/出片重拍）、2D 俯视雷达图、TSX 3D 零改码接管、Metal GPU 零 Chrome 离屏拍帧与录片 |
| **专业多轨剪辑** | 自由增删/命名多轨、真 A/B 交叉叠化转场、9 属性帧级贝塞尔关键帧曲线抽屉、Auto-Ducking、J/L Cut 音画分离、三路独立音频静音与轨道独奏 `S`、直击舞台 60fps 拖拽与改字 |
| **可编程视觉与生态** | Remotion + Three.js + RoughJS 确定性渲染、TSX 实时编辑与编译验画、三元解耦（`Skill × Style × Component`）、三层资产库（项目/个人/内置）、标准 `SKILL.md` 整目录全局/项目导入 |
| **多云全模态与智能辅助** | 1 分钟快速配置向导；独立插件式驱动直连 **阿里百炼**（Qwen3.5/Qwen-Image 3.0/Wan 3.0 & 2.7/HappyHorse 1.1/Animate Move&Mix/S2V/Kling v3）、**火山方舟**（Seedream 5.5/Seedance 2.5）、**MiniMax**（H3/Hailuo 2.3/Speech 2.8）与 OpenAI/DeepSeek/Anthropic/Gemini/Ollama；默认全关的可选三档 System 1 |
| **双向 MCP 与安全隔离** | 「一核两口」`CoCraftToolService`（20 项核心工具）同时驱动内置 Pi Coding Agent 与 Opt-in 本地受控 MCP 服务端；官方 `@modelcontextprotocol/sdk` 纯 URL MCP 客户端（JSON 配置 + 内联图片/资源预览）；macOS `sandbox-exec` `(deny default)` 沙箱、DNS/IPv6 SSRF 防护与私有 `MessageChannel` |
| **交付与分发** | 导出前全覆盖预检（Preflight）、后台 H.264/AAC MP4 与 PNG 静帧导出、Electron Metal GPU 离屏录片、Developer ID 签名与 Apple 公证 DMG 管线 |

## 代码结构

```text
src/
  core/                 工程模型、多轨、贝塞尔关键帧、空间摄影棚、多云能力、快速配置与检索
  composition/          Player / 离屏 Metal GPU / MP4 共用的 2D / Three.js / RoughJS 合成内核
  components/           时间线、属性、设置与快速配置向导、3D 导演棚、Agent 面板与对话框
  components/canvas/    创造画布模块化组件（工坊卡、镜头卡、实体/资产/组件卡、HUD、Omnibar、起点向导）
  styles/               按域拆分的样式模块（foundation / ide-shell / canvas / inspector-nle / director-studio / quickstart 等）
  lib/                  外部 PlayheadClock、画布避让排版、工作区状态与拖拽工具
  App.tsx               主工作台状态与视图协调
  preview.tsx           零桌面权限的独立预览沙箱页

electron/
  main.ts               桌面生命周期、服务装配、应用菜单与单通道 IPC 入口
  ipc/                  按域拆分的主进程 IPC 模块（project / media-vault / agent-tasks / skills / stage / asset-ops / system1）
  providers/            纯 Node 多云驱动（dashscope / ark / minimax / openai）
  tool-service.ts       「一核两口」统一工具服务层（内置 Agent 与外部 MCP 共用 20 项核心工具）
  offscreen-capture.ts  Electron 内置 Metal GPU 离屏抓帧、验画与 3D 预演录片引擎
  agents.ts             Pi Agent 宿主、任务并发隔离与停止即吊销提交权
  agent-worker.ts       独立 Pi 进程、软链防护、deny-default 沙箱与受限脚本执行
  mcp-bridge.ts         Opt-in 本地 127.0.0.1 Bearer 鉴权 MCP 桥接服务端
  mcp-client.ts         官方 @modelcontextprotocol/sdk 纯 URL MCP 客户端（Streamable HTTP + SSE）
  store.ts / vault.ts   不可变快照发布指针、O(1) 版本索引与双层内容寻址资产库
  generation.ts / jobs.ts  持久化多模态作业、崩溃续传、SSRF 防护与流式落盘
  render-worker.ts      独立 Remotion MP4 渲染进程
  media.ts / server.ts / settings.ts / system1.ts / packs.ts / code.ts

resources/              应用图标、10 套内置标准 Skills、随附摄影与影院级合成音效
scripts/                构建、签名公证、MCP stdio 服务端与 8 套自动化回归/真机验收脚本
docs/                   愿景、PRD、技术架构 v0.6、决策记录、迭代验收与评审档案
```

## 数据与运行边界

默认工程位于 `~/Library/Application Support/CoCraft/Projects`。原始导入媒体保持不变，工程默认引用原路径；Agent 与工坊生成的媒体、3D 预演录片与抽取帧会自动收集到工程 `assets/` 目录。

API 密钥与 MCP 自定义 Headers 均通过 Electron `safeStorage` 使用 macOS 系统钥匙串加密保存，不写入工程文件、不暴露给外部 MCP 工具。脚本执行与脚本联网默认关闭且按需授权，启用后经 macOS `sandbox-exec` `(deny default)` 限制写入任务工作区并阻断本机回环与敏感目录访问。

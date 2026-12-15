# CoCraft 技术架构（v0.6）

更新日期为 2026 年 12 月 12 日。状态：v0.6.0 架构现状（覆盖 Wave A–D 稳定化与解债、统一空间摄影棚与 3D 导演棚、一核两口工具服务层、双向 MCP、Electron Metal GPU 离屏渲染引擎、多云直连驱动与自由多轨贝塞尔关键帧）。

---

## 一、核心架构原则

1. **单一确定性合成内核（Single Remotion + Three.js + RoughJS Kernel）**
   - 实时预览（`@remotion/player`）、Metal GPU 离屏拍帧/录片（`OffscreenCaptureService`）与正式 MP4 导出（`@remotion/renderer`）共享同一套 React 合成树（[src/composition/Film.tsx](../src/composition/Film.tsx)）：普通音视频、真 A/B 交叉叠化转场、L1 电影化叠层与逐词高亮字幕、RoughJS 确定性手绘、TSX 动态图形组件，以及统一空间摄影棚（2.5D 多层视差 / 3D 导演白模 / 硬件贴屏 / `.glb` 骨骼 / 原生 WebGL2 3DGS 高斯泼溅），全部由帧号确定性驱动。
2. **双模同源不可变快照（Single Source of Truth）**
   - 「创造画布」「专业剪辑」与「3D 导演棚」读写同一份不可变 `Project` 版本快照。人工编辑、内置 Pi Agent 与外部 MCP 的所有写入全部经 `ProjectStore.edit()` 校验基线版本、锁定状态、内容指纹、选区作用域（`EditScope`）与组件写时复制（Copy-on-Write），原子推进 `.cocraft/head.json` 指针与 O(1) `.cocraft/revisions-index.json`。
3. **「一核两口」人机与生态能力统一**
   - 内置 Pi Coding Agent 与对外 Opt-in 本地 MCP 服务端共享同一份 [electron/tool-service.ts](../electron/tool-service.ts)（20 项核心工具），确保两套入口零能力漂移；外部能力通过官方 `@modelcontextprotocol/sdk` 纯 URL 客户端（[electron/mcp-client.ts](../electron/mcp-client.ts)）与三层优先级标准 `SKILL.md` 无缝接入。
4. **纵深隔离与安全边界**
   - 渲染进程零 Node 权限，[electron/preload.ts](../electron/preload.ts) 仅暴露单通道窄接口 `cocraft:call`；主进程按领域拆分为 `electron/ipc/*` 7 个模块共 78 项受控方法；独立预览页走私有 `MessageChannel` + 动态严格 CSP；Agent 工作区经递归 `lstat/readlink` 堵死悬空软链逃逸，脚本执行受 macOS `sandbox-exec` `(deny default)` 约束；远程媒体下载执行 DNS 全 IP / IPv6 / 云元数据 SSRF 防护与 512MB 流式落盘。

---

## 二、总体分层与模块边界

```mermaid
flowchart TB
  subgraph Renderer["Renderer 沙箱工作台 (React 19 + Vite)"]
    Shell["App.tsx + WorkbenchTitlebar"]
    Canvas["CreateCanvas + canvas/* (无限画布 / 工坊卡 / 起点主线)"]
    Edit["StageOverlay + Timeline + TimelineCurveDrawer + Inspector + AssetExplorer"]
    Studio3D["SpatialDirectorStudio + StageRadarOverlay (3D 导演棚)"]
    AgentUI["AgentPanel + AgentThread (含内联 MCP 媒体预览)"]
    SetupUI["SettingsDialog + QuickstartSetupPane (1 分钟向导 / MCP / Skills)"]
    Preview["preview.tsx (独立无权限 iframe · MessageChannel)"]
  end

  subgraph Core["共享纯领域内核 (src/core/ & src/composition/)"]
    ProjCore["project.ts / tracks.ts / keyframes.ts / storyboard.ts / taxonomy.ts"]
    StageCore["spatialStage.ts + SpatialStage.tsx + ThreeStage.tsx + RoughPrimitives.tsx + Film.tsx"]
    ModelCore["models.ts / quickstart.ts / mcp.ts / system1Rules.ts / catalog.ts"]
  end

  subgraph Main["Electron 主进程 (electron/)"]
    MainBoot["main.ts (生命周期 / 菜单 / 窗口 / 装配)"]
    IpcLayer["ipc/{project,media-vault,agent-tasks,skills,stage,asset-ops,system1}.ts (78 IPC)"]
    ToolSvc["tool-service.ts (一核两口 · 20 共享工具)"]
    StoreVault["store.ts (不可变快照) + vault.ts (双层内容寻址库) + settings.ts (safeStorage)"]
    MediaOffscreen["media.ts (FFmpeg) + server.ts (令牌媒体服) + offscreen-capture.ts (Metal GPU)"]
    GenProviders["generation.ts + jobs.ts + providers/{dashscope,ark,minimax,openai}.ts"]
    McpLayer["mcp-bridge.ts (本地 127.0.0.1 Server) + mcp-client.ts (官方 SDK URL Client)"]
    Sys1["system1.ts (默认关闭 · 三档可选决策层)"]
  end

  subgraph Workers["隔离工作进程"]
    AgentProc["agent-worker.ts (Pi SDK + guard + sandbox-exec)"]
    RenderProc["render-worker.ts (@remotion/renderer MP4 导出)"]
    McpStdio["scripts/cocraft-mcp.mjs (零依赖 stdio JSON-RPC 代理)"]
  end

  Renderer -->|"preload narrow IPC (cocraft:call)"| MainBoot --> IpcLayer
  IpcLayer --> StoreVault
  IpcLayer --> MediaOffscreen
  IpcLayer --> GenProviders
  IpcLayer --> Sys1
  IpcLayer --> McpLayer
  AgentProc <-->|"进程内 IPC (EditScope / 撤销提交权)"| ToolSvc
  McpStdio <-->|"127.0.0.1 Bearer Token"| McpLayer --> ToolSvc
  IpcLayer --> RenderProc
```

---

## 三、核心子系统职责

### 1. 主进程模块化 IPC 层（`electron/main.ts` + `electron/ipc/`）
- [electron/main.ts](../electron/main.ts) 仅负责单实例锁、应用生命周期、服务装配、原生菜单与 `cocraft:call` 发送方校验。
- 全部 78 项主进程方法收拢在 `electron/ipc/index.ts` 的 `IPC_HANDLERS` 映射表，按业务边界拆分为 7 个模块：
  - `project.ts`：启动引导、工程切换/编辑/撤销/历史派生、设置保存、MCP 桥接与客户端控制、导出预检与作业调度；
  - `media-vault.ts`：本地素材导入、SHA-256 指纹锁保护重连、SRT 导入导出、TSX 编译、离线/个人素材包与全局 Vault；
  - `agent-tasks.ts`：会话管理、多模态粘贴/文件附件、Agent 启停、提供商连通探针与多模态生成任务；
  - `skills.ts`：`project → user → builtin` 三层优先级 Skill 发现、新建覆盖、删除与整目录包导入；
  - `stage.ts`：统一空间摄影棚与 3D 导演棚拍摄管线（`captureReference` / `bakeSpatialVideo` / `captureSpatialPair` / `captureMultiCamStoryboard` / `shootDirectorShots` / `componentPoster`）；
  - `asset-ops.ts`：本地 FFmpeg 确定性加工（抽首尾帧、提取 WAV 音轨、`-14 LUFS` 响度标准化、气口去静音）与视觉反推文本节点；
  - `system1.ts`：可选三档 System 1 状态/测试/用量、Omnibar 本地分流、9:16 Auto-Reframe、候选质检挑优与智能标角色。

### 2. 双模工作台与 3D 导演棚（`src/components/` & `src/styles/`）
- **高频性能解耦**：时间线播放头由外部订阅对象 [src/lib/playheadClock.ts](../src/lib/playheadClock.ts) 驱动 GPU `translate3d` 与局部 `<PlayheadTimecode>`，`rAF` 节流预览 `seek`，播放与搓擦期间零根树重绘；舞台通过 `[data-clip-box]` 像素测量与 `live-transform` 实现 60fps 跟手操控。
- **创造画布组件化（`src/components/canvas/`）**：节点卡与交互层已拆分为 `CanvasStarterGuide`（3 分钟首片起点 + 引擎状态条）、`CanvasVaultCard`、`CanvasAssetCard`、`CanvasComponentCard`、`CanvasShotCard`、`CanvasGeneratorNode`、`CanvasGhostCard`、`CanvasFramesLayer`、`CanvasContextMenu`、`CanvasTopHud`、`CanvasLeftToolbar`、`CanvasMultiBar`、`CanvasOmnibar`、`CanvasForkPopover`、`CanvasDropMenu`、`CanvasAnimaticModal`。
- **完整版「3D 导演棚」（[SpatialDirectorStudio.tsx](../src/components/SpatialDirectorStudio.tsx)）**：以「片场布景 → 镜头单（`still` 定机位 vs `motion` 运镜）→ 拍摄出素材与 `sceneSignature` 变更重拍」三层模型组织；通过 `DirectorContext` 零改码接管自定义 TSX 3D 组件的 60fps 鼠标运镜与 5 通道渲染，配合 `StageRadarOverlay` 2D 俯视调度图与 1:1 像素对齐标尺/内联贝塞尔曲线抽屉形成闭环。
- **模块化样式体系（`src/styles/`）**：[src/workbench.css](../src/workbench.css) 作为按严格层叠顺序加载的样式清单，引入 9 个分域样式文件（`foundation` / `ide-shell` / `canvas-core` / `inspector-nle` / `agent-chat` / `director-studio` / `settings-waves` / `canvas-v3-pro` / `quickstart`），辅以独立光学微光层 [src/optical-light.css](../src/optical-light.css)。

### 3. 渲染、离屏 Metal GPU 与多云生成管线
- **Electron Metal GPU 离屏引擎（[electron/offscreen-capture.ts](../electron/offscreen-capture.ts)）**：复用隐藏沙箱 `BrowserWindow` + Apple Silicon Metal 硬件加速，零外部 Chrome 唤起、零 Dock 跳图标，接管全部静帧抽帧、组件封面、编译验画、多通道参考拍帧、首尾双拍与 3D 预演 MP4 录片（单帧 ~0.35s）。
- **正式交付渲染（[electron/render-worker.ts](../electron/render-worker.ts)）**：独立进程运行 `@remotion/renderer`（macOS 启用 `gl: 'angle'`），绑定不可变快照与引用计数媒体服务，优先使用 `chrome-headless-shell`，支持取消与原子替换落盘。
- **插件式多提供商驱动（`electron/providers/`）**：`dashscope.ts`、`ark.ts`、`minimax.ts`、`openai.ts` 与通用作业持久化、崩溃续传、SSRF 防护解耦；前端由 `modelInputCapabilities()` 与 `QUICKSTART_PROFILES`（[src/core/quickstart.ts](../src/core/quickstart.ts)）统一驱动表单与 1 分钟一键配置。

#### 资源占用与导出调度

- [画布视口](../src/hooks/useCanvasCamera.ts)在拖动和滚轮事件中直接更新世界坐标变换。累计平移 96 个屏幕像素、缩放或视口变化时重新计算显示范围。超过 24 个分镜时，只挂载视口与外围 192 像素缓冲区内的分镜卡。单选、输入焦点、候选对比、菜单及拖动中的分镜保留。编组、框选、连线、序号和串播仍使用完整数据。
- [画布连线](../src/styles/canvas-core.css)使用一次性虚线位移，静止后通过颜色和线宽标记选中状态。鼠标光晕在独立元素上移动，卡片几何信息批量读取后再写入样式。悬停 180 毫秒后才预览视频，最多播放 6 秒。隐藏窗口、最小化或失焦通过主进程事件终止悬停预览，同时保留页面可见性监听。串播与剪辑台的主动播放不受这条限制。
- [后台作业](../electron/jobs.ts)在应用实例内按顺序启动正式 MP4 导出。提交时保留工程版本和范围，等前一个进程退出、媒体引用释放后才启动下一份。取消排队直接移除该任务，取消运行中的任务则等待进程退出并清理临时文件。等待时出现同名文件会拒绝覆盖并继续下一项。运行中的渲染进程会尝试降低自身调度优先级。静帧与 3D 预演仍使用原有离屏队列。
- MP4 作业持久化版本、工程路径、成片 ID、缩放和闭区间帧号。正常退出前确认，再等待草稿保存，停进程前记录中断。异常退出后在下次初始化时识别残留作业。仅手动点选失败任务才能调用 `export.retry`，按当前工程 ID 和路径校验原快照，重新预检，检查直接引用素材中已有的 SHA-256 指纹。重导使用新输出名，不改工程版本指针。渲染从头开始，不自动重提云端作业。
- [媒体服务](../electron/server.ts)给每个渲染工作进程分配临时地址，将 ID 解析到该版本的素材和工程字体目录。渲染结束释放映射。这样用户可以在排队后用同一 ID 重新关联文件。快照不复制外部媒体，原文件仍需保留。多个独立测试进程之间不共享队列，性能测量与导出验收分开运行。

#### 时间单位与串播

- 工程中 `start`、`duration`、关键帧和标记是整数时间线帧，选段包含入点且不含出点。音视频与候选的 `sourceIn` 按成片帧率表示源时间，可有小数。分割取 `sourceIn + offset × playbackRate`，保留小数至播放器采样。图片、定格、非媒体对象分别按其自身规则处理。
- `updateSequence` 修改帧率时，在同一笔版本编辑内分别换算片段首尾边界，由两端之差计算时长。可复用组合素材跨帧率实例化也使用这一规则。锁定片段、换算后不足一帧的片段、折叠的有效选段都要先处理。换算后关键帧可能落在同一帧，保留现有轨道归并规则。旧版应用可能不接受小数源入点，请用当前版本继续编辑。
- 串播使用独立预览窗口与专属 `MessageChannel`，绑定同一套 `Film`、字体和成片版本。仅移除串播副本上的入出点，暂停后加载待更新的版本。时间进度来自播放器，跳转精剪时携带当前帧。快捷输入中的未提交文字按工程暂存在应用内存，文本卡另走工程写入队列。

### 4. Agent 沙箱、双向 MCP 与安全纵深
- **独立 Pi 进程与强边界（[electron/agents.ts](../electron/agents.ts) & [electron/agent-worker.ts](../electron/agent-worker.ts)）**：任务运行拥有独立工作副本与 `runId` 令牌；停止瞬间撤销提交资格并向子进程发送 `SIGTERM → 2s SIGKILL`；文件读写经递归软链 `guard()` 限制在授权根内；可选脚本执行通过 macOS `sandbox-exec` `(deny default)` 隔离用户隐私目录与本机回环。
- **双向 MCP**：
  - **对外服务（[electron/mcp-bridge.ts](../electron/mcp-bridge.ts) + [scripts/cocraft-mcp.mjs](../scripts/cocraft-mcp.mjs)）**：默认关闭，启用后仅监听 `127.0.0.1` 随机端口，32 字节随机 Bearer Token 以 `0600` 权限写入 `<userData>/mcp-bridge.json`，`timingSafeEqual` 鉴权，零密钥暴露。
  - **对内客户端（[electron/mcp-client.ts](../electron/mcp-client.ts)）**：基于官方 `@modelcontextprotocol/sdk`，仅连接用户配置中已运行的外部 MCP URL（`StreamableHTTPClientTransport` 优先，自动回退 `SSEClientTransport`），Headers 经 `safeStorage` 加密；工具返回的 `image` 与 `resource` 自动落盘 `.mcp-artifacts/` 并在对话内联呈现缩略图灯箱与视觉模型透传。

---

## 四、工程目录结构（Schema v2，兼容 v1）

```text
my-project.cocraft/
  project.json                  可读工程镜像（单源快照最新视图）
  brief.md                      创作目标、受众与风格约定
  assets/                       生成媒体、3D 预演录片、多通道抽帧、.glb/.spz 模型与随附资产
  components/                   独立 TSX 动态/3D 组件与导入素材包源码快照
  skills/                       项目级标准 SKILL.md（含附属 scripts/ 与 references/）
  exports/                      MP4 成片、PNG 静帧与 SRT 字幕导出
  .cocraft/
    head.json                   唯一原子发布指针（current / undo / redo）
    revisions-index.json        O(1) 轻量版本历史索引
    revisions/                  不可变工程快照序列
    analysis/                   音视频峰值波形、持久化时间戳转录缓存
    thumbnails/                 按内容哈希失效的精准抽帧缓存
    workspaces/                 各 Agent 任务隔离工作区与 .mcp-artifacts/
    sessions/                   Pi 会话历史与 Token 用量记录
```

# 第三方组件与分发

这是本机开发和评估构建。依赖的准确版本以 package-lock.json 为准。

| 组件 | 用途 | 来源与许可说明 |
| --- | --- | --- |
| Electron | macOS 桌面与独立进程 | https://www.electronjs.org/ · MIT；Chromium / Node 含各自许可 |
| React / Vite / TypeScript / esbuild | 工作台与构建 | 各项目官方 npm 包；许可保留在依赖中 |
| Pi coding agent | SDK、文件工具、会话与 Skills | https://github.com/earendil-works/pi · 包内许可 |
| Remotion | 预览与合成 | https://www.remotion.dev/docs/licensing · 不是对任意公司规模/产品嵌入一概免费的 MIT 组件；公开商业分发前确认适用授权 |
| Remotion compositor / FFmpeg | 媒体探测、缩略图、编码 | 随对应 Remotion 平台包固定版本，相关动态库与 LICENSE.md 保留于 resources/media-tools；公开分发前核对该二进制的 FFmpeg 构建选项及源码提供义务 |
| Lucide | UI 图标 | https://lucide.dev/ · ISC |
| Remotion best practices Skill | 编码 Agent 的视频知识 | 从本机已安装 Skill 镜像，原始路径 /Users/cuiyubao/.agents/skills/remotion-best-practices；生态入口 https://www.remotion.dev/docs/ai/skills |
| Pexels API | 可选视频搜索/导入 | https://www.pexels.com/api/documentation/ 与 https://www.pexels.com/license/；保存素材摄影师与来源，显示 Pexels 标识 |

CoCraft 内置海岸/沙丘/夜色 SVG、图标和合成氛围音为本轮原创，不是远程素材下载。macOS 本地配音调用用户系统已安装的声音。

包体没有打包用户当前的 Chrome。渲染优先寻找系统 Chrome/Chromium；缺失时由 Remotion 下载官方渲染浏览器到应用缓存。

## 0.2 新增资源

会话文本使用 MIT 许可的 react-markdown 与 remark-gfm。三张随附摄影由 ImageGen 为 CoCraft 生成，内置音效与底乐均来自随仓库提供的双声道程序合成源码。模板与 Signature 素材包的许可随清单保存。用户可从素材详情查看来源和适用许可。[随附摄影和音效许可](../resources/public/studio/LICENSE.md) · [素材包许可](../resources/packs/studio-signature/LICENSE.md)

## 0.6.1 扩展内置字体与程序合成音效库

- **12 款离线内置正版开源字体（SIL OFL 1.1）**：包含 6 款中文字体（得意黑 `Smiley Sans`、霞鹜文楷 Lite `LXGW WenKai Lite`、霞鹜新晰黑 `LXGW Neo XiHei`、朱雀仿宋 `Zhuque Fangsong`、站酷快乐体 `ZCOOL KuaiLe`、马善政毛笔楷书 `Ma Shan Zheng`）与 6 款西文/电影/等宽字体（`Inter`、`Space Grotesk`、`Playfair Display`、`Bebas Neue`、`JetBrains Mono`、`Caveat`），以无损 WOFF2 封装存放于 `resources/public/fonts/`，支持个人与商业视频创作及成片导出，完整版权方与协议原文见 [内置字体许可清单](../resources/public/fonts/LICENSE.md)。
- **33 条 48 kHz / 16-bit 立体声电影级内置音效与底乐**：由随仓自研程序合成脚本 [scripts/create-studio-audio.mjs](../scripts/create-studio-audio.mjs) 离线生成（涵盖转场扫风、冲击重音、交互标注、氛围环境与铺底音乐四大类），零外部第三方采样，详见 [随附摄影和音效许可](../resources/public/studio/LICENSE.md)。

本地发布使用 ad-hoc 签名，产物经过 `codesign --verify --deep --strict`。正式外部分发需使用相应的 Developer ID、Apple 公证及第三方许可。

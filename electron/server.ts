import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { extractVideoFrame } from './media';
import type { Asset } from '../src/core/types';

const mime: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.spz': 'application/octet-stream',
  '.splat': 'application/octet-stream',
  '.ksplat': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const ALLOWED_FONT_EXTS = new Set(['.ttf', '.otf', '.woff', '.woff2']);

const buildPreviewCsp = (selfHost: string) =>
  `default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' ${selfHost} data: blob:; media-src 'self' ${selfHost} blob: data:; connect-src 'self' ${selfHost} blob: data:; font-src 'self' ${selfHost} data:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'`;

// Headless Remotion render compositor uses an ephemeral localhost frame-extraction proxy.
const RENDER_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' http://127.0.0.1:* http://localhost:* data: blob:; media-src 'self' http://127.0.0.1:* http://localhost:* blob: data:; connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:* blob: data:; font-src 'self' http://127.0.0.1:* http://localhost:* data:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'";

export class MediaServer {
  private studioAssets = new Map<string, Asset>();
  private projectAssets = new Map<string, Asset>();
  private projectPath = '';
  private posterDir = '';
  private fontDirs = { builtinDir: '', userDir: '', projectDir: '' };
  private renderAssets = new Map<string, { asset: Asset; refs: number }>();
  private renderScopes = new Map<string, { assets: Map<string, Asset>; projectPath: string }>();
  private server: ReturnType<typeof createServer> | null = null;
  private selfHost = '';
  private token = randomBytes(24).toString('hex');
  origin = '';

  constructor(
    private rendererDir: string,
    private renderDir: string,
    private devUrl?: string,
  ) {}

  registerStudio(assets: Asset[]) {
    for (const a of assets) this.studioAssets.set(a.id, a);
  }

  /** Replaces active project asset scope so switched-away projects cannot be enumerated. */
  setProjectAssets(assets: Asset[], projectPath?: string) {
    this.projectAssets.clear();
    for (const a of assets) this.projectAssets.set(a.id, a);
    if (projectPath) this.projectPath = projectPath;
  }

  /** Sets directory for immutable rendered component poster thumbnails. */
  setPosterDir(dir: string) {
    this.posterDir = dir;
  }

  /** Configures directories served under `fonts/{builtin,user,project}/<file>`. */
  setFontDirs(opts: { builtinDir?: string; userDir?: string; projectDir?: string }) {
    if (opts.builtinDir !== undefined) this.fontDirs.builtinDir = opts.builtinDir;
    if (opts.userDir !== undefined) this.fontDirs.userDir = opts.userDir;
    if (opts.projectDir !== undefined) this.fontDirs.projectDir = opts.projectDir;
  }

  /** Ref-counted registration for in-flight background render jobs or silent component checks. */
  register(assets: Asset[]): string[] {
    const ids: string[] = [];
    for (const a of assets) {
      const existing = this.renderAssets.get(a.id);
      this.renderAssets.set(a.id, { asset: a, refs: (existing?.refs || 0) + 1 });
      ids.push(a.id);
    }
    return ids;
  }

  unregisterRenderAssets(ids: string[]) {
    for (const id of ids) {
      const existing = this.renderAssets.get(id);
      if (!existing) continue;
      if (existing.refs <= 1) this.renderAssets.delete(id);
      else existing.refs -= 1;
    }
  }

  // A relink can reuse an asset ID. Never fall back to the editable project's
  // mapping when the background worker asks for media from a pinned revision.
  bindRenderScope(assets: Asset[], projectPath = this.projectPath) {
    const key = randomBytes(16).toString('hex');
    this.renderScopes.set(key, { assets: new Map(assets.map(a => [a.id, a])), projectPath });
    return { origin: this.origin + '/snapshot/' + key, release: () => this.renderScopes.delete(key) };
  }

  private lookupAsset(id: string): Asset | undefined {
    return this.projectAssets.get(id) || this.studioAssets.get(id) || this.renderAssets.get(id)?.asset;
  }

  async start() {
    const server = createServer(
      (req, res) =>
        void this.serve(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(404);
          res.end();
        }),
    );
    this.server = server;
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    this.selfHost = `http://127.0.0.1:${addr.port}`;
    this.origin = `${this.selfHost}/${this.token}`;
    return this.origin;
  }

  close() {
    this.server?.close();
    this.server = null;
  }

  private async serve(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || '/', this.origin);
    const prefix = `/${this.token}/`;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404);
      res.end();
      return;
    }
    let route = decodeURIComponent(url.pathname.slice(prefix.length));
    const scoped = /^snapshot\/([a-f0-9]{32})\/(media\/.*|fonts\/.*)$/.exec(route);
    const snapshot = scoped && this.renderScopes.get(scoped[1]);
    if (scoped) {
      if (!snapshot) {
        res.writeHead(404);
        res.end();
        return;
      }
      route = scoped[2];
    }
    const projectPath = snapshot ? snapshot.projectPath : this.projectPath;
    let file: string | undefined;
    if (route.startsWith('media/')) {
      const id = route.slice(6);
      const asset = snapshot ? snapshot.assets.get(id) ?? this.studioAssets.get(id) : this.lookupAsset(id);
      if (asset && (url.searchParams.has('frame') || url.searchParams.has('t'))) {
        if (asset.kind === 'video' && existsSync(asset.path) && projectPath) {
          const fpsParam = Number(url.searchParams.get('fps') || asset.fps || 30);
          const safeFps = Number.isFinite(fpsParam) && fpsParam > 0 && fpsParam <= 240 ? fpsParam : 30;
          const tParam = url.searchParams.has('t')
            ? Number(url.searchParams.get('t')) / 1000
            : Number(url.searchParams.get('frame')) / safeFps;
          const timeSec = Number.isFinite(tParam) && tParam >= 0 ? tParam : 0;
          try {
            file = await extractVideoFrame(
              asset.path,
              projectPath,
              asset.id,
              timeSec,
              asset.duration,
              asset.sha256 || '',
            );
          } catch {
            file = asset.thumbnail;
          }
        } else {
          file = asset.thumbnail || asset.path;
        }
      } else {
        file = url.searchParams.has('thumbnail') ? asset?.thumbnail : asset?.path;
      }
    } else if (route.startsWith('poster/') && this.posterDir) {
      const name = route.slice(7);
      if (/^[a-zA-Z0-9_-]{6,80}\.png$/.test(name)) {
        const candidate = resolve(this.posterDir, name);
        if (candidate.startsWith(resolve(this.posterDir) + '/')) file = candidate;
      }
    } else if (route.startsWith('fonts/')) {
      const match = route.match(/^fonts\/(builtin|user|project)\/([^/]+)$/);
      if (match) {
        const scope = match[1];
        const name = match[2];
        const ext = extname(name).toLowerCase();
        if (ALLOWED_FONT_EXTS.has(ext) && !name.includes('..') && !name.includes('\\')) {
          const dir =
            scope === 'builtin'
              ? this.fontDirs.builtinDir
              : scope === 'user'
                ? this.fontDirs.userDir
                : snapshot && projectPath
                  ? resolve(projectPath, 'assets', 'fonts')
                  : this.fontDirs.projectDir || (projectPath ? resolve(projectPath, 'assets', 'fonts') : '');
          if (dir) {
            const resolvedDir = resolve(dir);
            const candidate = resolve(resolvedDir, name);
            if (candidate.startsWith(resolvedDir + '/')) file = candidate;
          }
        }
      }
    } else if (route.startsWith('render/')) {
      const candidate = resolve(this.renderDir, route.slice(7));
      if (candidate.startsWith(resolve(this.renderDir) + '/')) file = candidate;
    } else if (route.startsWith('ui/')) {
      const candidate = resolve(this.rendererDir, route.slice(3));
      if (candidate.startsWith(resolve(this.rendererDir) + '/')) file = candidate;
    }
    if (!file || !existsSync(file)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ext = extname(file).toLowerCase();
    if (route === 'ui/preview.html') {
      res.setHeader('Content-Security-Policy', buildPreviewCsp(this.selfHost));
    } else if (route === 'render/index.html') {
      // Enforce CSP on headless render composition too so untrusted TSX cannot exfiltrate over network.
      res.setHeader('Content-Security-Policy', RENDER_CSP);
    } else if (route.startsWith('media/') && ext === '.svg') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');
    if (info.size === 0) {
      res.writeHead(200, { 'Content-Length': 0 });
      res.end();
      return;
    }
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    let start = 0,
      end = info.size - 1;
    if (range) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), end) : end;
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${info.size}`,
        'Content-Length': end - start + 1,
      });
    } else res.writeHead(200, { 'Content-Length': info.size });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(file, { start, end });
    stream.pipe(res);
    res.on('close', () => stream.destroy());
  }
}

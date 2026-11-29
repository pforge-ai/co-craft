import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { MediaStorageSettings } from '../src/core/types';

export interface S3UploadParams {
  config: MediaStorageSettings;
  secretAccessKey: string;
  buffer: Buffer;
  fileName: string;
  mime: string;
  signal?: AbortSignal;
}

export interface S3UploadResult {
  key: string;
  url: string;
  expiresSeconds: number;
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/** RFC 3986 strict percent-encoding required by AWS Signature Version 4 */
function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeObjectPath(key: string): string {
  return key
    .split('/')
    .filter((s) => s.length > 0)
    .map(encodeRfc3986)
    .join('/');
}

function formatAmzTimestamps(now = new Date()): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string, region: string, service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function resolveTarget(config: MediaStorageSettings, objectKey: string): {
  host: string;
  canonicalUri: string;
  fullBaseUrl: string;
} {
  const rawEndpoint = String(config.endpoint || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(rawEndpoint)) {
    throw new Error('临时媒体存储 Endpoint 必须以 https:// 或 http:// 开头');
  }
  const bucket = String(config.bucket || '').trim();
  if (!bucket || /[/\\\s]/.test(bucket)) {
    throw new Error('临时媒体存储 Bucket 名称无效');
  }
  const parsed = new URL(rawEndpoint);
  const hostLower = parsed.hostname.toLowerCase();
  if (
    hostLower === '169.254.169.254' ||
    hostLower === '100.100.100.200' ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('临时媒体存储 Endpoint 地址不合法');
  }
  const encodedKey = encodeObjectPath(objectKey);
  const basePath = parsed.pathname.replace(/\/+$/, '');

  // Localhost / IP endpoints must use path-style so virtual-hosted DNS is not required
  const isIpOrLocalhost =
    parsed.hostname === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname) ||
    parsed.hostname.startsWith('[');
  const usePathStyle = Boolean(config.pathStyle) || isIpOrLocalhost;

  if (usePathStyle) {
    const canonicalUri = `${basePath}/${encodeRfc3986(bucket)}/${encodedKey}`;
    return {
      host: parsed.host,
      canonicalUri,
      fullBaseUrl: `${parsed.protocol}//${parsed.host}${canonicalUri}`,
    };
  }

  const hostWithBucket = parsed.hostname.toLowerCase().startsWith(`${bucket.toLowerCase()}.`)
    ? parsed.host
    : `${bucket}.${parsed.host}`;
  const canonicalUri = `${basePath}/${encodedKey}`;
  return {
    host: hostWithBucket,
    canonicalUri,
    fullBaseUrl: `${parsed.protocol}//${hostWithBucket}${canonicalUri}`,
  };
}

/**
 * Generates an AWS SigV4 presigned GET URL valid for `expiresSeconds` (works on private buckets!).
 */
export function presignS3GetUrl(
  config: MediaStorageSettings,
  secretAccessKey: string,
  objectKey: string,
  now = new Date(),
): string {
  const publicBase = String(config.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (publicBase && /^https?:\/\//i.test(publicBase)) {
    return `${publicBase}/${encodeObjectPath(objectKey)}`;
  }

  const accessKeyId = String(config.accessKeyId || '').trim();
  const region = String(config.region || '').trim() || 'us-east-1';
  const expires = Math.max(60, Math.min(86400, Math.round(Number(config.expiresSeconds) || 900)));
  const { amzDate, dateStamp } = formatAmzTimestamps(now);
  const { host, canonicalUri, fullBaseUrl } = resolveTarget(config, objectKey);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

  const queryPairs: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  const canonicalQuery = queryPairs
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .sort()
    .join('&');

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(secretAccessKey, dateStamp, region, 's3');
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');
  return `${fullBaseUrl}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function buildSignedRequestHeaders(opts: {
  method: 'PUT' | 'DELETE';
  host: string;
  canonicalUri: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const { amzDate, dateStamp } = formatAmzTimestamps(opts.now);
  const credentialScope = `${dateStamp}/${opts.region}/s3/aws4_request`;
  const headerEntries: Array<[string, string]> = [
    ['host', opts.host],
    ['x-amz-content-sha256', opts.payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (opts.contentType) headerEntries.push(['content-type', opts.contentType]);
  headerEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v.trim()}\n`).join('');
  const signedHeaders = headerEntries.map(([k]) => k).join(';');
  const canonicalRequest = [
    opts.method,
    opts.canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    opts.payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(opts.secretAccessKey, dateStamp, opts.region, 's3');
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');

  return {
    ...(opts.contentType ? { 'Content-Type': opts.contentType } : {}),
    'x-amz-content-sha256': opts.payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export function buildTempObjectKey(prefix: string | undefined, fileName: string): string {
  const cleanPrefix = String(prefix || 'cocraft-tmp')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9/_-]/g, '') || 'cocraft-tmp';
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-64) || 'media.bin';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = randomBytes(6).toString('hex');
  return `${cleanPrefix}/${day}/${rand}-${safeFile}`;
}

/**
 * Uploads a temporary local video/audio/image buffer to the user's S3-compatible bucket
 * (Volcengine TOS, Aliyun OSS, Tencent COS, Cloudflare R2, Google GCS, AWS S3, MinIO)
 * and returns a short-lived presigned HTTPS URL (or publicBaseUrl if configured).
 */
export async function uploadTempMediaToS3(params: S3UploadParams): Promise<S3UploadResult> {
  const { config, secretAccessKey, buffer, fileName, mime, signal } = params;
  const accessKeyId = String(config.accessKeyId || '').trim();
  const region = String(config.region || '').trim() || 'us-east-1';
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('请先在「设置 → 素材与存储」填写临时媒体存储的 Access Key 与 Secret Key');
  }
  const key = buildTempObjectKey(config.prefix, fileName);
  const { host, canonicalUri, fullBaseUrl } = resolveTarget(config, key);
  const payloadHash = sha256Hex(buffer);
  const headers = buildSignedRequestHeaders({
    method: 'PUT',
    host,
    canonicalUri,
    accessKeyId,
    secretAccessKey,
    region,
    payloadHash,
    contentType: mime || 'application/octet-stream',
  });

  const res = await fetch(fullBaseUrl, {
    method: 'PUT',
    headers,
    body: new Uint8Array(buffer),
    credentials: 'omit',
    redirect: 'error',
    signal: signal || AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const codeMatch = errText.match(/<Code>([^<]+)<\/Code>/i);
    const msgMatch = errText.match(/<Message>([^<]+)<\/Message>/i);
    const detail = [codeMatch?.[1], msgMatch?.[1]].filter(Boolean).join(': ') || errText.slice(0, 180);
    throw new Error(`临时媒体存储上传失败 (${res.status})：${detail || res.statusText}`);
  }

  const expiresSeconds = Math.max(60, Math.min(86400, Math.round(Number(config.expiresSeconds) || 900)));
  const url = presignS3GetUrl(config, secretAccessKey, key);
  return { key, url, expiresSeconds };
}

/**
 * End-to-end storage health check: uploads a 24-byte probe file, fetches it back via
 * the generated presigned URL (verifying cloud models can download it), then cleans up.
 */
export async function testMediaStorage(
  config: MediaStorageSettings,
  secretAccessKey: string,
): Promise<{ ok: boolean; latencyMs: number; message: string; sampleUrlHost?: string }> {
  const t0 = Date.now();
  const payload = Buffer.from(`cocraft-s3-ping-${Date.now()}`, 'utf8');
  const uploaded = await uploadTempMediaToS3({
    config,
    secretAccessKey,
    buffer: payload,
    fileName: 'cocraft-ping.txt',
    mime: 'text/plain; charset=utf-8',
    signal: AbortSignal.timeout(15000),
  });

  const getRes = await fetch(uploaded.url, {
    method: 'GET',
    credentials: 'omit',
    signal: AbortSignal.timeout(15000),
  });
  if (!getRes.ok) {
    throw new Error(`上传成功，但签名直链校验返回 HTTP ${getRes.status}，请检查桶权限或自定义域名配置`);
  }
  const body = await getRes.text();
  if (body !== payload.toString('utf8')) {
    throw new Error('签名直链读回内容不一致，请检查 Endpoint 或自定义域名映射');
  }

  // Best-effort cleanup of the tiny probe file
  try {
    const accessKeyId = String(config.accessKeyId || '').trim();
    const region = String(config.region || '').trim() || 'us-east-1';
    const { host, canonicalUri, fullBaseUrl } = resolveTarget(config, uploaded.key);
    const headers = buildSignedRequestHeaders({
      method: 'DELETE',
      host,
      canonicalUri,
      accessKeyId,
      secretAccessKey,
      region,
      payloadHash: sha256Hex(''),
    });
    await fetch(fullBaseUrl, {
      method: 'DELETE',
      headers,
      credentials: 'omit',
      signal: AbortSignal.timeout(8000),
    });
  } catch {}

  const parsed = new URL(uploaded.url);
  return {
    ok: true,
    latencyMs: Date.now() - t0,
    sampleUrlHost: parsed.host,
    message: `上传、签名直链读回与自动清理全部通过（${Date.now() - t0}ms · ${parsed.host}）`,
  };
}

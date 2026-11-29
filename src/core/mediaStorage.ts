import type { MediaStorageProviderPreset, MediaStorageSettings } from './types';

export interface MediaStoragePresetInfo {
  id: MediaStorageProviderPreset;
  name: string;
  badge?: string;
  endpoint: string;
  region: string;
  pathStyle: boolean;
  docUrl: string;
  hint: string;
}

export const MEDIA_STORAGE_PRESETS: MediaStoragePresetInfo[] = [
  {
    id: 'volc-tos',
    name: '火山引擎 TOS',
    badge: '推荐配 Seedance',
    endpoint: 'https://tos-s3-cn-beijing.volces.com',
    region: 'cn-beijing',
    pathStyle: false,
    docUrl: 'https://console.volcengine.com/tos/bucket',
    hint: '与火山方舟同一账号控制台，开一个北京区私有桶即可；支持 15 分钟私有签名直链，同城拉取极快。',
  },
  {
    id: 'aliyun-oss',
    name: '阿里云 OSS',
    badge: '国内通用',
    endpoint: 'https://oss-cn-hangzhou.aliyuncs.com',
    region: 'cn-hangzhou',
    pathStyle: false,
    docUrl: 'https://oss.console.aliyun.com/',
    hint: '按实际存储桶地域修改 Endpoint（如 oss-cn-beijing.aliyuncs.com）与 Region；无需开启公共读。',
  },
  {
    id: 'tencent-cos',
    name: '腾讯云 COS',
    endpoint: 'https://cos.ap-beijing.myqcloud.com',
    region: 'ap-beijing',
    pathStyle: false,
    docUrl: 'https://console.cloud.tencent.com/cos',
    hint: 'Bucket 需含 AppID 后缀（如 my-bucket-1250000000），私有桶签名直链开箱即用。',
  },
  {
    id: 'cloudflare-r2',
    name: 'Cloudflare R2',
    badge: '海外免流量费',
    endpoint: 'https://<account-id>.r2.cloudflarestorage.com',
    region: 'auto',
    pathStyle: true,
    docUrl: 'https://dash.cloudflare.com/?to=/:account/r2/overview',
    hint: '每月 10GB 免费额度且零下行流量费；把 <account-id> 换为你的 Cloudflare 账户 ID。',
  },
  {
    id: 'google-gcs',
    name: 'Google Cloud Storage',
    badge: '谷歌云 S3 互操作',
    endpoint: 'https://storage.googleapis.com',
    region: 'auto',
    pathStyle: true,
    docUrl: 'https://console.cloud.google.com/storage/settings;tab=interoperability',
    hint: '在 GCS 控制台「设置 → 互操作性」创建 HMAC 密钥即可兼容 S3 签名直链（注意：国内模型服务器可能无法直连谷歌域名，配 Seedance 请选国内 TOS/OSS）。',
  },
  {
    id: 'custom',
    name: '自定义 S3 兼容',
    endpoint: '',
    region: 'us-east-1',
    pathStyle: true,
    docUrl: '',
    hint: '支持 AWS S3、MinIO、七牛/又拍 S3 兼容网关等标准 AWS Signature V4 对象存储。',
  },
];

export function defaultMediaStorageSettings(): MediaStorageSettings {
  return {
    enabled: false,
    preset: 'volc-tos',
    endpoint: 'https://tos-s3-cn-beijing.volces.com',
    region: 'cn-beijing',
    bucket: '',
    accessKeyId: '',
    hasSecretAccessKey: false,
    pathStyle: false,
    publicBaseUrl: '',
    prefix: 'cocraft-tmp',
    expiresSeconds: 900,
  };
}

export function isMediaStorageConfigured(s?: MediaStorageSettings | null): boolean {
  if (!s || !s.enabled) return false;
  return Boolean(
    s.endpoint?.trim() &&
      /^https?:\/\//i.test(s.endpoint.trim()) &&
      !s.endpoint.includes('<') &&
      s.bucket?.trim() &&
      s.accessKeyId?.trim() &&
      (s.hasSecretAccessKey || s.secretAccessKey?.trim()),
  );
}

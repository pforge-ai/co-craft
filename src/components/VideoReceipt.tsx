import React from 'react';
import type { Asset } from '../core/types';

export function VideoReceipt({ asset }: { asset: Asset }) {
  const d = asset.videoDelivery;
  const seconds = (s: number) => Number(s.toFixed(2)) + ' 秒';
  if (!d)
    return asset.kind === 'video' ? (
      <div className="video-receipt">
        {seconds(asset.duration)}
        {asset.hasAudio === false ? ' · 无声' : ''}
      </div>
    ) : null;
  return (
    <div className="video-receipt">
      <div>{[d.modelId, d.resolution, '用时 ' + seconds(d.elapsedSeconds)].filter(Boolean).join(' · ')}</div>
      <div>
        {d.reported ? '服务商用量' : '本地测量'} · {d.input > 0 && '输入 ' + seconds(d.input) + ' · '}输出{' '}
        {seconds(d.output)}
      </div>
      {d.estimate && <span title={'按 ' + d.priceDate + ' 公开单价估算，实际以账单为准'}>{d.estimate}</span>}
    </div>
  );
}

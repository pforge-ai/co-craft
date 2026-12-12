import React from 'react';
import {
  Box,
  Clapperboard,
  CirclePlay,
  FileText,
  Scissors,
  Code2,
  UserRound,
  Clock3,
  SlidersHorizontal,
} from 'lucide-react';
import type { ProjectSummary } from '../../core/types';

interface StarterProps {
  children: React.ReactNode;
  recent: ProjectSummary[];
  onOpen: (path: string) => void;
  onStartSpatialDirector: () => void;
  onCreateScriptNode: () => void;
  onStartVideo: () => void;
  onStartCodeMotion: () => void;
  onImportAndEdit: () => void;
  onDemo: () => void;
  onCreateSubject: () => void;
  onOpenQuickSetup?: () => void;
}

export function CanvasStarterGuide(props: StarterProps) {
  return (
    <section className="cc-empty-hero creator-start" onPointerDown={(e) => e.stopPropagation()}>
      <h2>今天想创作什么？</h2>
      {props.children}
      <div className="creator-actions">
        <button onClick={props.onCreateScriptNode} title="每行一个镜头，文稿自动保存在工程中">
          <FileText />
          写剧本
        </button>
        <button onClick={props.onStartVideo} title="创建视频生成卡，确认参数后再提交">
          <Clapperboard />
          生成视频
        </button>
        <button onClick={props.onImportAndEdit} title="选择媒体并加入时间线，按 U 可只导入素材">
          <Scissors />
          导入剪辑
        </button>
        <button onClick={props.onStartSpatialDirector} title="布置场景、设计运镜并录制预演">
          <Box />
          3D 导演棚
        </button>
      </div>
      <div className="creator-extras">
        <button onClick={props.onDemo} title="新建《相位之间》横版和竖版工程，可离线剪辑和导出">
          <CirclePlay />
          试剪 20 秒样片
        </button>
        <button onClick={props.onStartCodeMotion}>
          <Code2 />
          动态图解
        </button>
        <button onClick={props.onCreateSubject}>
          <UserRound />
          角色设定
        </button>
        {props.onOpenQuickSetup && (
          <button onClick={props.onOpenQuickSetup}>
            <SlidersHorizontal />
            配置模型
          </button>
        )}
      </div>
      {props.recent.length > 0 && (
        <div className="creator-recent">
          <span>
            <Clock3 />
            最近项目
          </span>
          {props.recent.slice(0, 3).map((p) => (
            <button key={p.id} onClick={() => props.onOpen(p.path)} title={p.path}>
              {p.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

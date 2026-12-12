import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { uid } from '../core/project';
import type { EditOperation, ProjectEnvelope, VaultItem } from '../core/types';
import { errorText } from '../lib/workbenchState';

interface Draft {
  base: VaultItem;
  text: string;
  projectId: string;
  composing: boolean;
}

// The queue survives a mode change. A project revision (also emitted for background
// jobs) is not proof that a particular keystroke has reached disk.
export function useCanvasDrafts(
  env: RefObject<ProjectEnvelope | null>,
  queue: RefObject<Promise<void>>,
  accept: (e: ProjectEnvelope) => void,
  notify: (s: string, error?: boolean) => void,
) {
  const pending = useRef(new Map<string, Draft>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [values, setValues] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const display = useCallback(() => {
    setValues(Object.fromEntries(Array.from(pending.current, ([id, d]) => [id, d.text])));
  }, []);

  const flush = useCallback(
    (asCopy = false) => {
      clearTimeout(timer.current);
      const save = queue.current
        .then(async () => {
          while (pending.current.size) {
            const current = env.current?.project;
            if (!current) throw new Error('工程尚未打开');
            const batch = [...pending.current.entries()];
            const ops: EditOperation[] = [];
            for (const [id, d] of batch) {
              if (d.composing) throw new Error('请先完成输入法选字');
              if (d.projectId !== current.id) throw new Error('工程已切换，草稿仍保留');
              const item = current.vault?.find((v) => v.id === id);
              if (item && item.textContent === d.text) continue;
              const conflict = !item || (item.textContent ?? '') !== (d.base.textContent ?? '');
              if (conflict && !asCopy)
                throw new Error('原文已更改或删除。可将草稿另存为文本卡，保留双方内容');
              const base = conflict ? { ...d.base, id: uid('vault'), name: d.base.name + ' · 草稿' } : item!;
              ops.push({
                type: 'putVaultItem',
                item: {
                  ...base,
                  textContent: d.text,
                  version: base.version + 1,
                  updatedAt: new Date().toISOString(),
                },
              });
            }
            if (ops.length) {
              setSaving(true);
              const result = await window.cocraft.call<ProjectEnvelope>('project.edit', {
                projectId: current.id,
                baseRevision: current.revision,
                name: '保存画布文稿',
                operations: ops,
              });
              if (
                env.current?.project.id === current.id &&
                env.current.project.revision <= result.project.revision
              )
                accept(result);
            }
            for (const [id, d] of batch) {
              const latest = pending.current.get(id);
              if (latest === d) pending.current.delete(id);
              else if (latest) latest.base = { ...latest.base, textContent: d.text };
            }
            display();
            setFailure('');
          }
        })
        .finally(() => setSaving(false));
      queue.current = save.catch((e) => {
        const message = errorText(e);
        setFailure(message);
        notify(message, true);
      });
      return save;
    },
    [accept, display, env, notify, queue],
  );

  const change = useCallback(
    (item: VaultItem, text: string, composing = false) => {
      const old = pending.current.get(item.id);
      pending.current.set(item.id, {
        base: old?.base ?? item,
        projectId: env.current!.project.id,
        text,
        composing,
      });
      display();
      clearTimeout(timer.current);
      if (!composing) timer.current = setTimeout(() => void flush().catch(() => {}), 550);
    },
    [display, env, flush],
  );

  useEffect(() => {
    const off = window.cocraft.on('menu', (action) => {
      if (action !== 'flush-drafts') return;
      void flush().then(
        () => window.cocraft.call('draft.closed', { saved: true }),
        () => window.cocraft.call('draft.closed', { saved: false }),
      );
    });
    void window.cocraft.call('draft.ready');
    return () => {
      clearTimeout(timer.current);
      off();
    };
  }, [flush]);

  return { change, flush, values, failure, saving, dirty: Object.keys(values).length > 0 };
}

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { CanvasPoint, CanvasSize } from '../lib/canvasLayout';

// Move the world directly during a gesture. Refresh the render window before the
// overscan runs out, without reconciling every card on every pointer event.
const STEP = 96;
const BUFFER = STEP * 2;
const initial = { x: 96, y: 80 };

export function useCanvasCamera(viewport: RefObject<HTMLDivElement | null>) {
  const worldRef = useRef<HTMLDivElement>(null);
  const panRef = useRef(initial);
  const zoomRef = useRef(0.95);
  const onPan = useRef<(() => void) | null>(null);
  const [view, setView] = useState({ ...initial, zoom: zoomRef.current, width: 0, height: 0 });
  const last = useRef(view);

  const move = useCallback(
    (point: CanvasPoint, zoom: number, resize = false) => {
      panRef.current = point;
      zoomRef.current = zoom;
      if (worldRef.current) {
        worldRef.current.style.transform = `translate(${point.x}px, ${point.y}px) scale(${zoom})`;
      }
      const prev = last.current;
      if (
        resize ||
        zoom !== prev.zoom ||
        Math.abs(point.x - prev.x) >= STEP ||
        Math.abs(point.y - prev.y) >= STEP
      ) {
        const width = resize ? (viewport.current?.clientWidth ?? 0) : prev.width;
        const height = resize ? (viewport.current?.clientHeight ?? 0) : prev.height;
        if (
          prev.x !== point.x ||
          prev.y !== point.y ||
          prev.zoom !== zoom ||
          prev.width !== width ||
          prev.height !== height
        ) {
          last.current = { ...point, zoom, width, height };
          setView(last.current);
        }
      }
      if (!resize && zoom === prev.zoom) onPan.current?.();
    },
    [viewport],
  );

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => move(panRef.current, zoomRef.current, true);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [move, viewport]);

  const setPan = useCallback(
    (update: CanvasPoint | ((p: CanvasPoint) => CanvasPoint)) =>
      move(typeof update === 'function' ? update(panRef.current) : update, zoomRef.current),
    [move],
  );

  function zoomAt(next: number, focus?: CanvasPoint) {
    const z = Math.max(0.35, Math.min(1.5, Math.round(next * 100) / 100));
    const ratio = z / zoomRef.current;
    const anchor = focus ?? { x: view.width / 2, y: view.height / 2 };
    const p = panRef.current;
    move({ x: anchor.x + (p.x - anchor.x) * ratio, y: anchor.y + (p.y - anchor.y) * ratio }, z);
  }

  function inView(point: CanvasPoint, size: CanvasSize) {
    const { width, height, x, y, zoom } = view;
    return (
      x + point.x * zoom <= width + BUFFER &&
      y + point.y * zoom <= height + BUFFER &&
      x + (point.x + size.w) * zoom >= -BUFFER &&
      y + (point.y + size.h) * zoom >= -BUFFER
    );
  }
  return { worldRef, panRef, zoomRef, zoom: view.zoom, setPan, move, zoomAt, inView, onPan };
}

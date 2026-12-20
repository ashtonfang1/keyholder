import { useEffect, useRef } from 'react';

export type WaveMode = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'emergency';

const BAR_COUNT = 28;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function Waveform({ mode, bars = BAR_COUNT }: { mode: WaveMode; bars?: number }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const children = Array.from(container.children) as HTMLElement[];
    if (children.length === 0) return;
    if (prefersReducedMotion()) {
      const level: Record<WaveMode, number> = {
        idle: 0.14,
        connecting: 0.3,
        listening: 0.55,
        thinking: 0.32,
        speaking: 0.62,
        ended: 0.1,
        emergency: 0.5
      };
      children.forEach((bar, index) => {
        const shaped = 0.55 + 0.45 * Math.sin((index / (children.length - 1)) * Math.PI);
        bar.style.transform = `scaleY(${Math.max(0.08, level[mode] * shaped).toFixed(3)})`;
      });
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      for (let i = 0; i < children.length; i += 1) {
        const norm = i / Math.max(1, children.length - 1);
        const shape = 0.42 + 0.58 * Math.sin(norm * Math.PI);
        let value = 0.08;
        if (mode === 'listening') {
          value = 0.28 + 0.55 * Math.abs(Math.sin(t * 6.4 + i * 0.62)) + 0.16 * Math.sin(t * 13.1 + i * 1.31);
        } else if (mode === 'speaking') {
          value = 0.22 + 0.52 * Math.abs(Math.sin(t * 8.2 + i * 0.55)) + 0.18 * Math.abs(Math.sin(t * 3.4 + i * 0.21));
        } else if (mode === 'thinking') {
          value = 0.12 + 0.3 * Math.abs(Math.sin(t * 4.2 + i * 0.34 - t * 1.1)) + 0.06 * Math.sin(t * 9 + i);
        } else if (mode === 'connecting') {
          value = 0.14 + 0.22 * Math.abs(Math.sin(t * 3.6 + i * 0.4));
        } else if (mode === 'emergency') {
          value = 0.24 + 0.5 * Math.abs(Math.sin(t * 5.6 + i * 0.5));
        } else if (mode === 'ended') {
          value = 0.06 + 0.04 * Math.sin(t * 1.4 + i * 0.5);
        } else {
          value = 0.07 + 0.05 * Math.sin(t * 1.7 + i * 0.42);
        }
        const height = Math.max(0.06, Math.min(1, value * shape * 1.45));
        children[i].style.transform = `scaleY(${height.toFixed(3)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mode]);

  return (
    <div ref={containerRef} className={`waveform waveform--${mode}`} data-mode={mode} aria-hidden="true">
      {Array.from({ length: bars }).map((_, index) => (
        <span key={index} className="wave-bar" />
      ))}
    </div>
  );
}

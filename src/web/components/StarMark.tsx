import { useEffect, useRef, useState } from "react";

export function StarMark({ size = 40 }: { size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pose, setPose] = useState({ x: 0, y: 0, tilt: 0 });

  useEffect(() => {
    function onMove(event: MouseEvent) {
      const node = ref.current;
      if (!node) return;
      const box = node.getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(5, distance / 36);
      setPose({
        x: (dx / distance) * reach,
        y: (dy / distance) * reach,
        tilt: Math.max(-10, Math.min(10, dx / 28)),
      });
    }
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return (
    <div
      ref={ref}
      className="star-mark"
      style={{ width: size, height: size, transform: `translate(${pose.x}px, ${pose.y}px) rotate(${pose.tilt}deg)` }}
      aria-hidden="true"
    >
      <svg className="star-idle" viewBox="0 0 64 64" width={size} height={size}>
        <path
          d="M29.58 11.60 Q32.00 7.00 34.42 11.60 L37.51 17.48 Q39.94 22.08 45.06 22.96 L51.60 24.08 Q56.73 24.97 53.10 28.69 L48.47 33.45 Q44.84 37.17 45.58 42.32 L46.54 48.89 Q47.28 54.03 42.62 51.74 L36.66 48.80 Q32.00 46.50 27.34 48.80 L21.38 51.74 Q16.72 54.03 17.46 48.89 L18.42 42.32 Q19.16 37.17 15.53 33.45 L10.90 28.69 Q7.27 24.97 12.40 24.08 L18.94 22.96 Q24.06 22.08 26.49 17.48 Z"
          fill="#b794f6"
        />
        <ellipse cx="26.4" cy="31.2" rx="2.7" ry="5.4" fill="#111111" transform="rotate(18 26.4 31.2)" />
        <ellipse cx="37.6" cy="31.2" rx="2.7" ry="5.4" fill="#111111" transform="rotate(18 37.6 31.2)" />
      </svg>
    </div>
  );
}

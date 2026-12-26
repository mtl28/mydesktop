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
          d="M32 5.5c7.2 0 11.2 5.4 10.6 12.2 6.6-1.6 15.2 2.6 15.2 12.1 0 8.4-6.4 12.6-13.4 12.2 1.8 7.4-3.2 16.2-12.4 16.6-9.2-.4-14.2-9.2-12.4-16.6-7 .4-13.4-3.8-13.4-12.2 0-9.5 8.6-13.7 15.2-12.1C20.8 10.9 24.8 5.5 32 5.5Z"
          fill="#b794f6"
        />
        <ellipse cx="25.2" cy="30.2" rx="3.3" ry="6.6" fill="#111111" transform="rotate(18 25.2 30.2)" />
        <ellipse cx="38.4" cy="27.4" rx="3.3" ry="6.6" fill="#111111" transform="rotate(18 38.4 27.4)" />
      </svg>
    </div>
  );
}

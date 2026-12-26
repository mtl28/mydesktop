import { useEffect, useRef, useState } from "react";

export function StarMark({ size = 40, reading = true }: { size?: number; reading?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState({ x: 0, y: reading ? 1.4 : 0 });

  useEffect(() => {
    function onMove(event: MouseEvent) {
      const node = ref.current;
      if (!node) return;
      const box = node.getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(2.4, distance / 28);
      setLook({
        x: (dx / distance) * reach,
        y: (dy / distance) * reach + (reading ? 0.6 : 0),
      });
    }
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [reading]);

  return (
    <div ref={ref} className={`star-mark ${reading ? "is-reading" : ""}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <path
          d="M32 4.5 38.6 22.2 57.5 23.4 43.2 35.4 47.8 53.8 32 43.6 16.2 53.8 20.8 35.4 6.5 23.4 25.4 22.2Z"
          fill="#a78bfa"
          stroke="#7c3aed"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <circle cx="25.5" cy="28.5" r="4.2" fill="#120c1c" />
        <circle cx="38.5" cy="28.5" r="4.2" fill="#120c1c" />
        <circle cx={25.5 + look.x} cy={28.5 + look.y} r="1.7" fill="#f5f3ff" />
        <circle cx={38.5 + look.x} cy={28.5 + look.y} r="1.7" fill="#f5f3ff" />
      </svg>
      {reading ? (
        <svg className="star-book" viewBox="0 0 36 16" width={size * 0.72} height={size * 0.32}>
          <path d="M2 3.5c5-2 10-2 16 1 6-3 11-3 16-1v10c-5-1.6-10-1.4-16 1.2C12 12.1 7 11.9 2 13.5Z" fill="#2c2144" stroke="#c4b5fd" strokeWidth="1.2" />
          <path d="M18 4.6v10" stroke="#c4b5fd" strokeWidth="1" />
        </svg>
      ) : null}
    </div>
  );
}

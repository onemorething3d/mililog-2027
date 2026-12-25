import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * 밀리로그 로고 마크: 가로 타임라인(지난·지금·다음 일정 막대)과 앰버 '오늘' 표식.
 * `public/icons/icon.svg`·`src/app/icon.svg`와 같은 그림이에요.
 * `animated`면 처음 그릴 때 막대가 미끄러져 들어오고 표식이 내려와요(움직임 줄이기 설정이면 멈춰 있어요).
 */
export function BrandMark({ size = 28, className = "", animated = false }: { size?: number; className?: string; animated?: boolean }) {
  const id = useId();
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden="true" className={cn("brand-mark shrink-0", animated && "is-animated", className)}>
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b55f0" />
          <stop offset="1" stopColor="#3a2fb5" />
        </linearGradient>
        <radialGradient id={`${id}sh`} cx="0.18" cy="0.02" r="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${id}bg)`} />
      <rect width="512" height="512" rx="116" fill={`url(#${id}sh)`} />
      <rect className="bm-bar bm-bar--1" x="92" y="138" width="180" height="62" rx="31" fill="#fff" fillOpacity="0.42" />
      <rect className="bm-bar bm-bar--2" x="164" y="226" width="256" height="62" rx="31" fill="#fff" />
      <rect className="bm-bar bm-bar--3" x="248" y="314" width="140" height="62" rx="31" fill="#fff" fillOpacity="0.78" />
      <g className="bm-now">
        <rect x="286" y="108" width="28" height="304" rx="14" fill="#fbbf24" />
        <circle cx="300" cy="108" r="34" fill="#fbbf24" />
        <circle cx="300" cy="108" r="13" fill="#3a2fb5" />
      </g>
    </svg>
  );
}

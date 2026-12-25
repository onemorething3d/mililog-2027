/*
 * 달력 좌우 스와이프 판정. 가로로 충분히(임계치 이상) 밀었고, 가로 이동이 세로 이동보다
 * 확실히 클 때만 달을 넘겨요. 세로 스크롤 중의 흔들림은 무시해요.
 */
export const SWIPE_MIN_DISTANCE = 50;
/** 가로 이동이 세로 이동의 몇 배 이상이어야 스와이프로 볼지 */
export const SWIPE_DOMINANCE = 1.5;

/**
 * 손가락 이동량(dx: 오른쪽 +, dy: 아래 +)으로 넘길 달 수를 정해요.
 * 왼쪽으로 밀면(dx < 0) 다음 달(+1), 오른쪽으로 밀면(dx > 0) 이전 달(-1), 아니면 0.
 */
export function swipeMonthDelta(dx: number, dy: number, minDistance = SWIPE_MIN_DISTANCE): -1 | 0 | 1 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < minDistance) return 0;
  if (ax < ay * SWIPE_DOMINANCE) return 0;
  return dx < 0 ? 1 : -1;
}

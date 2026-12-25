/**
 * 아주 가벼운 요청 횟수 제한 (서버 전용, 인스턴스 메모리).
 *
 * 로그인·가입·비밀번호 찾기처럼 남이 마구 부를 수 있는 API를 IP별로 묶어서 막아요.
 * 서버리스에서는 인스턴스마다 따로 세지만(최선 노력), 한 곳에서 몰아치는 시도는 충분히 늦춰요.
 * Supabase Auth 자체의 제한과 함께 써요.
 */

export interface RateLimitRule {
  /** 창 안에서 허용하는 요청 수 */
  max: number;
  /** 창 길이 (ms) */
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  /** 남은 요청 수 */
  remaining: number;
  /** 다시 시도할 수 있을 때까지 남은 초 (ok면 0) */
  retryAfterSec: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_KEYS = 10_000;

export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(private readonly now: () => number = Date.now) {}

  hit(key: string, rule: RateLimitRule): RateLimitResult {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + rule.windowMs };
      this.buckets.delete(key);
      this.buckets.set(key, bucket);
      this.prune(now);
    }
    bucket.count += 1;
    if (bucket.count > rule.max) {
      return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
    }
    return { ok: true, remaining: rule.max - bucket.count, retryAfterSec: 0 };
  }

  /** 시험용 */
  get size(): number {
    return this.buckets.size;
  }

  private prune(now: number) {
    if (this.buckets.size <= MAX_KEYS) return;
    // 만료된 것부터 지우고, 그래도 많으면 오래된 순으로 지워요(Map은 넣은 순서를 지켜요).
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
    while (this.buckets.size > MAX_KEYS) this.buckets.delete(this.buckets.keys().next().value!);
  }
}

/** 개발 서버 HMR에도 유지되도록 globalThis에 둬요. */
export function sharedRateLimiter(): RateLimiter {
  const g = globalThis as typeof globalThis & { __mililogRateLimiter?: RateLimiter };
  g.__mililogRateLimiter ??= new RateLimiter();
  return g.__mililogRateLimiter;
}

/**
 * 요청한 쪽 IP. 프록시(Vercel 등)가 붙이는 `x-forwarded-for`의 첫 값, 없으면 `x-real-ip`.
 * 둘 다 없으면 "unknown" 하나로 묶어요.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = request.headers.get("x-real-ip")?.trim();
  const ip = forwarded || real || "unknown";
  return ip.slice(0, 64);
}

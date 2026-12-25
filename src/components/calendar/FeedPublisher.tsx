"use client";

import { useEffect } from "react";
import { useRecords, useServiceSettings } from "@/lib/hooks/use-service";
import { publishLocalFeed } from "@/lib/storage/feed-token";
import { isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * 로컬 모드(Supabase 없음)에서 이 기기의 설정·기록 사본을 서버 메모리에 올려
 * `/api/calendar/feed.ics?token=…` 구독 주소가 바로 동작하게 해요. Supabase 모드에서는 아무것도 안 해요.
 */
export function FeedPublisher() {
  const settings = useServiceSettings();
  const records = useRecords();

  useEffect(() => {
    if (isSupabaseConfigured() || settings === undefined || records === undefined) return;
    const timer = window.setTimeout(() => void publishLocalFeed(), 400);
    return () => window.clearTimeout(timer);
  }, [settings, records]);

  return null;
}

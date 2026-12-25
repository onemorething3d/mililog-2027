"use client";

import { useEffect } from "react";
import { checkForAppUpdate, clearMililogPageCaches, shouldRunUpdateCheck } from "./sw-update";

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** 프로덕션에서만 `/sw.js`를 등록하고, 포그라운드 복귀 시 새 배포가 있으면 자동 새로고침해요. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const clientBuildId = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
    const hadController = Boolean(navigator.serviceWorker.controller);
    let registration: ServiceWorkerRegistration | undefined;
    let lastCheckedAt = 0;
    let reloading = false;

    const safeReload = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    const runCheck = () => {
      if (reloading || navigator.onLine === false) return;
      const now = Date.now();
      if (!shouldRunUpdateCheck(lastCheckedAt, now)) return;
      lastCheckedAt = now;

      void checkForAppUpdate({
        clientBuildId,
        isOnline: navigator.onLine,
        storage: getSessionStorage(),
        clearPageCaches: clearMililogPageCaches,
        updateRegistration: () => (registration ? registration.update() : navigator.serviceWorker.getRegistration().then((r) => r?.update())),
        reload: safeReload,
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") runCheck();
    };

    const onPageShow = () => {
      runCheck();
    };

    const onControllerChange = () => {
      if (!hadController || reloading) return;
      safeReload();
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
      })
      .catch(() => {
        // 등록 실패해도 앱은 온라인으로 그대로 써요.
      });

    runCheck();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}

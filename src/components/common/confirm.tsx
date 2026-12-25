"use client";

import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Request {
  title: string;
  description: string;
  confirmLabel: string;
  destructive: boolean;
  resolve: (ok: boolean) => void;
}

let push: ((r: Request) => void) | null = null;

function labelFor(message: string): { label: string; destructive: boolean } {
  if (/로그아웃/.test(message)) return { label: "로그아웃", destructive: false };
  if (/지울|지워/.test(message)) return { label: "지우기", destructive: true };
  if (/새로 만들/.test(message)) return { label: "새로 만들기", destructive: true };
  if (/바꿀/.test(message)) return { label: "바꾸기", destructive: false };
  return { label: "확인", destructive: false };
}

/**
 * `window.confirm` 대신 쓰는 shadcn AlertDialog 확인 창.
 * 첫 줄은 제목, 나머지 줄은 설명으로 보여 줘요. `<ConfirmHost />`가 없으면 브라우저 confirm으로 대신해요.
 */
export function confirmDialog(message: string): Promise<boolean> {
  const [title, ...rest] = message.split("\n");
  const { label, destructive } = labelFor(message);
  if (!push) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => push!({ title, description: rest.join("\n"), confirmLabel: label, destructive, resolve }));
}

export function ConfirmHost() {
  const [req, setReq] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    push = (r) => {
      setReq(r);
      setOpen(true);
    };
    return () => {
      push = null;
    };
  }, []);

  const close = (ok: boolean) => {
    req?.resolve(ok);
    setOpen(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && close(false)}>
      <AlertDialogContent className="gap-5 rounded-lg p-6 shadow-raised ring-0 data-[size=default]:max-w-[22rem] data-[size=default]:sm:max-w-[22rem]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[17px] font-bold">{req?.title}</AlertDialogTitle>
          {req?.description ? (
            <AlertDialogDescription className="text-[14px] leading-relaxed whitespace-pre-line">{req.description}</AlertDialogDescription>
          ) : (
            <AlertDialogDescription className="sr-only">확인이 필요해요</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter className="-mx-6 -mb-6 grid grid-cols-2 gap-2 rounded-b-lg border-border bg-transparent px-6 pt-4 pb-6">
          <AlertDialogCancel onClick={() => close(false)}>
            취소
          </AlertDialogCancel>
          <AlertDialogAction
            variant={req?.destructive ? "destructiveSolid" : "default"}
            onClick={() => close(true)}
          >
            {req?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

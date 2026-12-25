import type { Metadata } from "next";
import { IcsImport } from "@/components/calendar/IcsImport";

export const metadata: Metadata = { title: ".ics 가져오기" };

export default function Page() {
  // 넓은 화면에서도 미리보기 목록이 너무 길게 늘어나지 않게 폭을 잡아요.
  return (
    <div className="mx-auto max-w-3xl">
      <IcsImport />
    </div>
  );
}

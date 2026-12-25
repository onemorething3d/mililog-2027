import type { Metadata } from "next";
import { ResetPasswordPage } from "@/components/settings/ResetPasswordPage";

export const metadata: Metadata = { title: "새 비밀번호" };

export default function Page() {
  return <ResetPasswordPage />;
}

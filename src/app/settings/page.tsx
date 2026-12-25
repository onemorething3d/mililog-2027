import type { Metadata } from "next";
import { SettingsPage } from "@/components/settings/SettingsForm";

export const metadata: Metadata = { title: "복무 설정" };

export default function Page() {
  return <SettingsPage />;
}

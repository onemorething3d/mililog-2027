import type { Metadata } from "next";
import { ExamsPage } from "@/components/tracker/ExamsPage";

export const metadata: Metadata = { title: "진급 평가" };

export default function Page() {
  return <ExamsPage />;
}

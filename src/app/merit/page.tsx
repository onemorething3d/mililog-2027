import type { Metadata } from "next";
import { MeritPage } from "@/components/tracker/MeritPage";

export const metadata: Metadata = { title: "상벌점" };

export default function Page() {
  return <MeritPage />;
}

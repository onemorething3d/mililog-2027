import type { Metadata } from "next";
import { LeavePage } from "@/components/tracker/LeavePage";

export const metadata: Metadata = { title: "출타" };

export default function Page() {
  return <LeavePage />;
}

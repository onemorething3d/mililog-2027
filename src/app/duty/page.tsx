import type { Metadata } from "next";
import { DutyPage } from "@/components/tracker/DutyPage";

export const metadata: Metadata = { title: "근무" };

export default function Page() {
  return <DutyPage />;
}

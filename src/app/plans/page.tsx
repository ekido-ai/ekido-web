import type { Metadata } from "next";
import { PlansView } from "@/components/plans/plans-view";

export const metadata: Metadata = {
  title: "Plans",
  description: "Monthly plans and fixed per-job prices.",
  robots: { index: false, follow: false },
};

export default function PlansPage() {
  return (
    <div className="mx-auto max-w-6xl py-6">
      <PlansView />
    </div>
  );
}

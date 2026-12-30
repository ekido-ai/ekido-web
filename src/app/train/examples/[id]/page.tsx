import { Suspense } from "react";
import type { Metadata } from "next";
import { Panel } from "@/components/ui/panel";
import { SkeletonLines } from "@/components/ui/states";
import { ExamplesView } from "@/components/train/examples-view";

export const metadata: Metadata = { title: "Written examples", robots: { index: false, follow: false } };

// A customer's own set of written examples, known only at request time (same pattern as /jobs/[id]).
export const instant = false;

async function Examples({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamplesView setId={id} />;
}

export default function ExamplesPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6">
      <Suspense fallback={<Panel><SkeletonLines lines={5} /></Panel>}>
        <Examples params={params} />
      </Suspense>
    </div>
  );
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BulkRuns } from "@/components/bulk/bulk-runs";

export const metadata: Metadata = {
  title: "Bulk runs",
  description: "Upload a file of rows, see the price, follow the run and download the answers.",
  robots: { index: false, follow: false },
};

export default async function BulkPage() {
  const t = await getTranslations("bulkRuns");
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-ink-2">{t("lead")}</p>
      </div>
      <BulkRuns />
    </div>
  );
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DeletionStatusForm } from "@/components/settings/deletion-status-form";
import { Panel } from "@/components/ui/panel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("deletionStatus");
  return {
    title: t("title"),
    description: t("metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default async function DeletionStatusPage() {
  const t = await getTranslations("deletionStatus");
  return (
    <div className="mx-auto max-w-lg space-y-6 py-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-ink-2">{t("lead")}</p>
      </div>
      <Panel>
        <DeletionStatusForm />
      </Panel>
    </div>
  );
}

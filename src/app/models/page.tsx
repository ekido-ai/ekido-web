import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ModelsList } from "@/components/models/models-list";

export const metadata: Metadata = {
  title: "My models",
  description: "Models your team trained, their quality test result, and what you can do with each one.",
  robots: { index: false, follow: false },
};

export default async function ModelsPage() {
  const t = await getTranslations("myModels");
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-ink-2">{t("lead")}</p>
      </div>
      <ModelsList />
    </div>
  );
}

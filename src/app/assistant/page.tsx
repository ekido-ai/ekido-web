import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AssistantChat } from "@/components/assistant/assistant-chat";

export const metadata: Metadata = { title: "Ekido Assistant", description: "Describe a job in plain words and get the recipe that fits it." };

export default async function AssistantPage() {
  const t = await getTranslations("assistantChat");
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-ink-2">{t("lead")}</p>
      </div>
      <AssistantChat />
    </div>
  );
}

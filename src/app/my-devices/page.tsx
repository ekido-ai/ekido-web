import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MyDevices } from "@/components/devices/my-devices";

export const metadata: Metadata = {
  title: "My devices",
  description: "Every phone and computer you earn with, and what each one earned.",
  robots: { index: false, follow: false },
};

export default async function MyDevicesPage() {
  const t = await getTranslations("myDevices");
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-ink-2">{t("lead")}</p>
      </div>
      <MyDevices />
    </div>
  );
}

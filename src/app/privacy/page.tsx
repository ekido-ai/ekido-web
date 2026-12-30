import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Contact, Doc, Section } from "@/components/legal/doc";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("privacy");
  return { title: t("title"), description: t("metaDescription") };
}

// Section ids are fixed so links work in every language.
const SHORT = ["noTracking", "blockchain", "deviceReads", "deviceNames"] as const;
const COORDINATOR = ["device", "job", "running"] as const;
const STORAGE = ["theme", "source", "session", "account", "providerProgress", "notice"] as const;

const tags = {
  b: (c: React.ReactNode) => <strong>{c}</strong>,
  code: (c: React.ReactNode) => <code>{c}</code>,
  contact: () => <Contact />,
  deletionStatus: (c: React.ReactNode) => <Link href="/deletion-status">{c}</Link>,
};

export default function PrivacyPage() {
  const t = useTranslations("privacy");
  return (
    <Doc title={t("title")} updated={t("updated")} intro={t("intro")}>
      <Section id="the-short-version" title={t("sections.short.title")}>
        <ul>
          {SHORT.map((k) => (
            <li key={k}>{t(`sections.short.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="what-reaches-our-coordinator" title={t("sections.coordinator.title")}>
        <p>{t("sections.coordinator.lead")}</p>
        <ul>
          {COORDINATOR.map((k) => (
            <li key={k}>{t.rich(`sections.coordinator.items.${k}`, tags)}</li>
          ))}
        </ul>
        <p>{t("sections.coordinator.tail")}</p>
      </Section>

      <Section id="what-is-public-on-the-blockchain" title={t("sections.chain.title")}>
        <p>{t("sections.chain.body")}</p>
      </Section>

      <Section id="who-else-sees-your-requests" title={t("sections.others.title")}>
        <p>{t.rich("sections.others.body", tags)}</p>
      </Section>

      <Section id="cookies" title={t("sections.cookies.title")}>
        <p>{t.rich("sections.cookies.lead", tags)}</p>
        <p>{t("sections.cookies.listLead")}</p>
        <ul>
          {STORAGE.map((k) => (
            <li key={k}>{t.rich(`sections.cookies.items.${k}`, tags)}</li>
          ))}
        </ul>
        <p>{t("sections.cookies.tail")}</p>
      </Section>

      <Section id="your-rights-under-indian-law" title={t("sections.rights.title")}>
        <p>{t.rich("sections.rights.body", tags)}</p>
      </Section>

      <Section id="how-long-we-keep-things" title={t("sections.retention.title")}>
        <p>{t("sections.retention.body")}</p>
      </Section>

      <Section id="your-choices" title={t("sections.choices.title")}>
        <p>{t.rich("sections.choices.body", tags)}</p>
      </Section>

      <Section id="children" title={t("sections.children.title")}>
        <p>{t("sections.children.body")}</p>
      </Section>

      <Section id="changes" title={t("sections.changes.title")}>
        <p>{t("sections.changes.body")}</p>
      </Section>
    </Doc>
  );
}

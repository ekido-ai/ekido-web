import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Contact, Doc, Section } from "@/components/legal/doc";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("acceptableUse");
  return { title: t("title"), description: t("metaDescription") };
}

/*
 * Ticket C18. A plain-language draft, pending the policy review in A4 (Arvind) and a lawyer's sign-off before Ekido
 * handles real money. Copy lives in messages/en.json (acceptableUse.*); other locales fall back to English until a
 * reviewed legal translation exists.
 */
const SHORT = ["lawful", "personalData", "devices", "enforce"] as const;
const DISALLOWED = ["law", "csam", "harass", "deceive", "malware", "weapons"] as const;
const DATA = ["rights", "strip", "sensitive"] as const;
const RUN_DEVICE = ["approved", "confidential", "honest", "key"] as const;
const API = ["keys", "limits", "test"] as const;

const tags = {
  code: (c: React.ReactNode) => <code>{c}</code>,
  contact: () => <Contact />,
};

export default function AcceptableUsePage() {
  const t = useTranslations("acceptableUse");
  return (
    <Doc title={t("title")} updated={t("updated")} intro={t("intro")}>
      <Section id="the-short-version" title={t("sections.short.title")}>
        <ul>
          {SHORT.map((k) => (
            <li key={k}>{t(`sections.short.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="jobs-we-don-t-run" title={t("sections.disallowed.title")}>
        <p>{t("sections.disallowed.lead")}</p>
        <ul>
          {DISALLOWED.map((k) => (
            <li key={k}>{t(`sections.disallowed.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="your-data" title={t("sections.data.title")}>
        <ul>
          {DATA.map((k) => (
            <li key={k}>{t(`sections.data.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="if-you-run-a-device" title={t("sections.runDevice.title")}>
        <ul>
          {RUN_DEVICE.map((k) => (
            <li key={k}>{t(`sections.runDevice.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="if-you-use-the-api" title={t("sections.api.title")}>
        <ul>
          {API.map((k) => (
            <li key={k}>{t.rich(`sections.api.items.${k}`, tags)}</li>
          ))}
        </ul>
      </Section>

      <Section id="what-we-do-about-misuse" title={t("sections.misuse.title")}>
        <p>{t("sections.misuse.body")}</p>
      </Section>

      <Section id="report-a-problem" title={t("sections.report.title")}>
        <p>{t.rich("sections.report.body", tags)}</p>
      </Section>
    </Doc>
  );
}

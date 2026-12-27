import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Contact, Doc, Section } from "@/components/legal/doc";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("security");
  return { title: t("title"), description: t("metaDescription") };
}

// Section ids are fixed so links work in every language.
const REPORTING = ["write", "scope", "time"] as const;
const MONEY = ["signatures", "sum", "pull", "withdraw"] as const;
const PROVIDER = ["templates", "checkpoints", "docker"] as const;
const LIMITS = ["unaudited", "collusion", "confidential", "selfReported", "publicEval"] as const;

const tags = {
  code: (c: React.ReactNode) => <code>{c}</code>,
  contact: () => <Contact />,
};

export default function SecurityPage() {
  const t = useTranslations("security");
  return (
    <Doc title={t("title")} updated={t("updated")} intro={t("intro")}>
      <Section id="reporting-a-vulnerability" title={t("sections.reporting.title")}>
        <ul>
          {REPORTING.map((k) => (
            <li key={k}>{t.rich(`sections.reporting.items.${k}`, tags)}</li>
          ))}
        </ul>
      </Section>

      <Section id="what-protects-money-today" title={t("sections.money.title")}>
        <ul>
          {MONEY.map((k) => (
            <li key={k}>{t.rich(`sections.money.items.${k}`, tags)}</li>
          ))}
        </ul>
      </Section>

      <Section id="what-protects-your-machine-as-a-provider" title={t("sections.provider.title")}>
        <ul>
          {PROVIDER.map((k) => (
            <li key={k}>{t(`sections.provider.items.${k}`)}</li>
          ))}
        </ul>
      </Section>

      <Section id="known-limits" title={t("sections.limits.title")}>
        <ul>
          {LIMITS.map((k) => (
            <li key={k}>{t(`sections.limits.items.${k}`)}</li>
          ))}
        </ul>
      </Section>
    </Doc>
  );
}

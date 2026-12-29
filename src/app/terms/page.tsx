import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Contact, Doc, Section } from "@/components/legal/doc";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("terms");
  return { title: t("title"), description: t("metaDescription") };
}

// Section ids are fixed so links work in every language.
const PROTOTYPE = ["testnet", "unaudited", "stop", "advice"] as const;
const SUBMIT_JOB = ["data", "budget", "disputes"] as const;
const RUN_DEVICE = ["hardware", "risk", "paid", "key"] as const;

const tags = {
  b: (c: React.ReactNode) => <strong>{c}</strong>,
  aup: (c: React.ReactNode) => <a href="/acceptable-use">{c}</a>,
  contact: () => <Contact />,
};

export default function TermsPage() {
  const t = useTranslations("terms");
  return (
    <Doc title={t("title")} updated={t("updated")} intro={t("intro")}>
      <Section id="this-is-a-prototype-on-a-test-network" title={t("sections.prototype.title")}>
        <ul>
          {PROTOTYPE.map((k) => (
            <li key={k}>{t.rich(`sections.prototype.items.${k}`, tags)}</li>
          ))}
        </ul>
      </Section>

      <Section id="what-ekido-does-and-doesn-t-promise" title={t("sections.promises.title")}>
        <p>{t("sections.promises.p1")}</p>
        <p>{t("sections.promises.p2")}</p>
      </Section>

      <Section id="if-you-submit-a-job" title={t("sections.submitJob.title")}>
        <ul>
          {SUBMIT_JOB.map((k) => (
            <li key={k}>{t(`sections.submitJob.items.${k}`)}</li>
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

      <Section id="acceptable-use" title={t("sections.acceptableUse.title")}>
        <p>{t.rich("sections.acceptableUse.body", tags)}</p>
      </Section>

      <Section id="liability" title={t("sections.liability.title")}>
        <p>{t("sections.liability.body")}</p>
      </Section>

      <Section id="contact" title={t("sections.contact.title")}>
        <p>{t.rich("sections.contact.body", tags)}</p>
      </Section>
    </Doc>
  );
}

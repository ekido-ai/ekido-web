"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { BASE_SEPOLIA } from "@/lib/chain/read";
import { platform } from "@/lib/platform/api";
import type { ChainProof } from "@/lib/platform/proof";

/**
 * Where the proof of a paid job or a finished bulk run is on the public chain. It holds hashes only: the quote, the signed check and the
 * payment, never the data and never who did the work. A failed request shows nothing: the result itself does not depend on it.
 */
export function ChainProofLine({ id, load }: { id: string; load: (orgId: string) => Promise<ChainProof> }) {
  const t = useTranslations("chainProof");
  const [found, setFound] = useState<{ id: string; proof: ChainProof } | null>(null);
  useEffect(() => {
    let alive = true;
    platform
      .me()
      .then((me) => load(me.orgs[0]?.org_id ?? ""))
      .then((proof) => alive && setFound({ id, proof }), () => undefined);
    return () => {
      alive = false;
    };
    // `load` is a new function on every render; the id says whether it is another job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const proof = found?.id === id ? found.proof : null;
  if (!proof || proof.status === "none") return null;
  if (proof.status === "waiting") return <p className="text-sm text-ink-2">{t("waiting")}</p>;

  const save = () => {
    const { record, index, tree_size, path, batch } = proof;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ record, index, tree_size, path, batch }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `ekido-proof-${id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-2">{t("anchored")}</p>
      <div className="flex flex-wrap gap-2">
        {proof.batch.tx_hash && (
          <a href={`${BASE_SEPOLIA.explorer}/tx/${encodeURIComponent(proof.batch.tx_hash)}`} target="_blank" rel="noreferrer" className={buttonStyles("secondary", "sm")}>
            {t("see")}
          </a>
        )}
        <Button size="sm" onClick={save}>{t("save")}</Button>
      </div>
    </div>
  );
}

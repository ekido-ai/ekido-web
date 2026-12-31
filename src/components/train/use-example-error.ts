import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";

export function useExampleError() {
  const t = useTranslations("examples");
  const te = useTranslations("errors");
  return useCallback(
    (error: unknown) =>
      error instanceof PlatformError && OWN_CODES.includes(error.code)
        ? t(`errors.${error.code}`)
        : explainError(error, te),
    [t, te],
  );
}

const OWN_CODES = [
  "NOT_IN_REVIEW",
  "NOT_IN_SAMPLE",
  "NO_REGENERATIONS_LEFT",
  "CANNOT_REJECT",
  "NOT_PAID",
  "ALREADY_STARTED",
  "NOT_A_DISTILLATION",
  "GENERATION_REFUSED",
  "JOB_REFUSED",
  "UNAVAILABLE",
  "PAYMENTS_UNAVAILABLE",
  "GATEWAY_UNREACHABLE",
  "FEW_EXAMPLES_UNAVAILABLE",
  "TOO_FEW_SEEDS",
  "TOO_MANY_SEEDS",
];

/** The proof of a paid job or a finished bulk run, as the Platform gives it to its customer: hashes, and their place on the chain. */
export type ChainProof =
  | { status: "none" }
  | { status: "waiting" }
  | {
      status: "anchored";
      record: Record<string, string>;
      index: number;
      tree_size: number;
      path: unknown[];
      batch: { status: string; tx_hash: string | null; [field: string]: unknown };
    };

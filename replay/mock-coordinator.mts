/**
 * MOCK coordinator for dashboard development. Not Piyush's coordinator, not real data.
 *
 * Speaks the shapes in plan.md section E, plus two PROPOSED additions the dashboard uses:
 *   - first WS message {"kind":"hello","server":"mock-coordinator","provenance":"sample"}
 *   - WS query ?after=N so a reconnect resumes instead of replaying everything
 *     (?after_seq=N is the same, for the old LiveSource dialect)
 *
 * The stream speaks the real coordinator's wire shape (docs/schemas/events.schema.json):
 * one frame per event, {"id","ts","type","job_id","data"} with gapless ids from 1,
 * translated from the sample recording at startup. The live page (RealLiveSource) drops
 * any frame without a numeric id and wraps each frame in [event], so a batched array
 * frame would lose the whole batch: never send one. The REST side answers the live
 * page's poll too: GET /jobs/<id>, GET /jobs/<id>/timeline?after=N, GET /providers.
 *
 *   npm run mock                       # http://127.0.0.1:8787, 1x speed
 *   npm run mock -- --speed=4          # faster
 *   npm run mock -- --drop-every=20    # close every socket every 20 s (tests reconnect)
 *   npm run mock -- --port=8787
 *
 * Listens on 127.0.0.1 only.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import type { Recording } from "../src/lib/events/types.ts";
import type { RealEvent, RealProvider } from "../src/lib/live/translate.ts";

const arg = (name: string, def: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? def;
const PORT = Number(arg("port", "8787"));
const SPEED = Math.max(0.1, Number(arg("speed", "1")));
const DROP_EVERY_S = Number(arg("drop-every", "0"));

const here = dirname(fileURLToPath(import.meta.url));
const rec: Recording = JSON.parse(readFileSync(join(here, "recordings", "sample-demo.json"), "utf8"));
const events = [...rec.events].sort((a, b) => a.seq - b.seq);
const t0 = Date.parse(events[0].ts);
/** The recorded run's budget, as the live page's source-context assumes for every demo job. */
const SAMPLE_BUDGET_USDC = "5";

/**
 * The sample recording is the dashboard's own event shape (plan.md section J):
 * {seq, type, ts, payload}. The live page (RealLiveSource) speaks the real
 * coordinator's wire shape instead: {id, ts, type, job_id, data}, with gapless
 * ids from 1 — receive() only stores events with a numeric id, and translate()
 * reads e.data, so a dashboard-shaped frame is dropped whole. Translated once
 * at startup; the job_id is attached per connection, from the URL the client
 * asked for, as the real coordinator streams that job's own events.
 *
 * Two sample types have no wire case in src/lib/live/translate.ts and are left
 * out of the stream on purpose: provider.updated (the live page reads providers
 * from GET /providers, answered from the same payloads below) and
 * settlement.computed (it comes from GET /jobs/<id>/settlement-preview, which
 * this mock does not implement yet).
 */
type WireTemplate = { id: number; ts: string; type: string; data: Record<string, unknown> };

function toWire(e: (typeof events)[number]): Omit<WireTemplate, "id">[] {
  const p = e.payload as Record<string, unknown>;
  const base = { ts: e.ts, type: e.type };
  switch (e.type) {
    case "provider.updated":
    case "settlement.computed":
      return [];
    case "chain.tx":
      return [
        {
          ...base,
          data: {
            action: p.kind,
            status: p.status,
            tx_hash: p.tx_hash,
            local_chain: p.chain !== "base-sepolia",
            explorer_url: p.explorer_url,
          },
        },
      ];
    case "checkpoint.committed":
    case "checkpoint.verified":
    case "checkpoint.accepted":
    case "checkpoint.rejected": {
      const data: Record<string, unknown> = { checkpoint_hash: p.manifest_hash, step: p.step, signer: null };
      if (typeof p.reason === "string") data.reason = p.reason;
      return [{ ...base, data }];
    }
    case "quality.result": {
      // One wire event per verifier; the page accumulates the votes per checkpoint.
      const verifiers = (p.verifiers as { signer: string; verdict: string }[]) ?? [];
      return verifiers.map((v) => ({
        ...base,
        data: {
          checkpoint_hash: p.checkpoint_id,
          verifier: v.signer,
          verdict: v.verdict === "pass" ? "PASS" : "REJECT",
          accuracy: p.accuracy,
          difference: (p.accuracy as number) - (p.reference as number),
          ci_lower: p.ci_lower,
          margin: p.margin,
        },
      }));
    }
    case "compile.decision": {
      const probe = (p.probe as { peak_mem_mib?: number; steps_per_s?: number } | null) ?? null;
      return [
        {
          ...base,
          data: {
            provider_id: p.provider_id,
            attempt: p.attempt,
            decision: p.verdict === "accepted" ? "ACCEPTED" : "REJECTED",
            exec: p.to,
            from_exec: p.from,
            peak_mem_mib: probe?.peak_mem_mib ?? null,
            steps_per_s: probe?.steps_per_s ?? null,
          },
        },
      ];
    }
    case "recovery.step": {
      const data: Record<string, unknown> = {
        attempt: p.attempt,
        stage: p.stage,
        fencing_token: p.fencing_token,
        detail: p.detail,
      };
      if (typeof p.provider_id === "string") data.provider_id = p.provider_id;
      if (typeof p.checkpoint_id === "string") data.checkpoint_hash = p.checkpoint_id;
      if (typeof p.lost_steps === "number") data.lost_steps = p.lost_steps;
      return [{ ...base, data }];
    }
    case "failure.detected":
      return [{ ...base, data: { provider_id: p.provider_id, cause: p.cause, injected: p.injected } }];
    case "telemetry.sample":
      return [
        {
          ...base,
          data: {
            provider_id: p.provider_id,
            util_pct: p.util_pct,
            mem_used_mib: p.mem_used_mib,
            temp_c: p.temp_c,
            power_w: p.power_w,
            source: p.source,
          },
        },
      ];
    default:
      // job.state_changed, training.progress: the wire data is the payload as-is.
      return [{ ...base, data: { ...p } }];
  }
}

/** Gapless ids from 1, in recording order: the live page counts "caught up" only where there is no gap below. */
const wireTemplates: WireTemplate[] = events
  .flatMap(toWire)
  .map((w, i) => ({ ...w, id: i + 1 }));

/** The providers the live page reads from GET /providers, from the recording's first provider.updated per id. */
const wireProviders: RealProvider[] = (() => {
  const seen = new Map<string, RealProvider>();
  for (const e of events) {
    if (e.type !== "provider.updated") continue;
    const p = e.payload as {
      provider_id: string;
      name: string;
      kind: "REAL" | "CAPPED_PROFILE" | "INJECTED_FAULT";
      status: string;
      physical_gpu_id: string;
      gpu: { model: string; vram_mib: number; compute_cap: string; cap_mib: number | null; evidence: string };
      price_per_step_usdc: string;
    };
    if (seen.has(p.provider_id)) continue;
    seen.set(p.provider_id, {
      provider_id: p.provider_id,
      name: p.name,
      kind: p.kind,
      status: p.status.toUpperCase(),
      capacity_mib: p.gpu.cap_mib,
      price_per_step: p.price_per_step_usdc,
      gpu_model: p.gpu.model,
      gpu_vram_mib: p.gpu.vram_mib,
      compute_cap: p.gpu.compute_cap,
      hardware_evidence: p.gpu.evidence,
      physical_gpu_id: p.physical_gpu_id,
    });
  }
  return [...seen.values()];
})();

function wireEvent(w: WireTemplate, jobId: string): RealEvent {
  return { id: w.id, ts: w.ts, type: w.type, job_id: jobId, data: w.data };
}

/** Wall-clock ms the sample stream started playing (first socket connection or first poll); the /timeline clock. */
let streamStartWall: number | null = null;
/** Offset of the first streamed event from the recording start; the stream's clock starts there. */
const streamStartOffset = Date.parse(wireTemplates[0].ts) - t0;

/**
 * GET /settlements, shaped like the coordinator's Settlement rows (job_id, status, verdict, txs).
 *   --settlements=123             how many rows (0 = empty state)
 *   --settlements-paging=offset   honours ?offset (default) | ignore (always first page) | missing (404)
 */
const SETTLE_N = Number(arg("settlements", "123"));
const SETTLE_PAGING = arg("settlements-paging", "offset");
const PAYEES = ["0x1111111111111111111111111111111111111111", "0x2222222222222222222222222222222222222222"];
const settlements = Array.from({ length: SETTLE_N }, (_, i) => {
  const n = SETTLE_N - i; // newest first
  const kind = n % 10 === 0 ? "DISPUTED" : n % 7 === 0 ? "ATTESTED" : n % 13 === 0 ? "FAILED" : "SETTLED";
  const tx = (tag: string) => "0x" + createHash("sha256").update(`${tag}${n}`).digest("hex");
  const a = 2_000_000 + (n % 5) * 250_000;
  const b = n % 3 === 0 ? 0 : 1_000_000;
  const failed = kind === "FAILED";
  return {
    job_id: `job-mock-${String(n).padStart(4, "0")}`,
    job_state: failed ? "REFUNDED" : kind === "DISPUTED" ? "DISPUTED" : kind === "ATTESTED" ? "COMPLETED" : "SETTLED",
    status: kind === "ATTESTED" ? "ATTESTED" : "SETTLED",
    verdict: {
      jobId: tx("job"),
      passed: !failed,
      payees: failed ? [] : b ? PAYEES : [PAYEES[0]],
      amounts: failed ? [] : b ? [a, b] : [a],
      refund: failed ? 10_000_000 : 10_000_000 - a - b,
      expiry: 1_800_000_000,
    },
    submit_tx: tx("submit"),
    finalize_tx: kind === "ATTESTED" ? null : tx("finalize"),
    created_at: new Date(Date.UTC(2026, 10, 7) - i * 60_000).toISOString(),
    mock: true,
  };
});

const idem = new Map<string, { status: number; body: unknown }>();
const jobs = new Map<string, { state: string }>();
const sha = (x: unknown) => "0x" + createHash("sha256").update(JSON.stringify(x)).digest("hex");

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Idempotency-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64_000) throw new Error("body too large");
  }
  return raw ? JSON.parse(raw) : null;
}

/** Replays the original response for a repeated Idempotency-Key (plan.md section E). */
function idempotent(req: IncomingMessage, res: ServerResponse, make: () => { status: number; body: unknown }) {
  const key = req.headers["idempotency-key"];
  if (typeof key !== "string" || !key) return send(res, 400, { error: "MISSING_IDEMPOTENCY_KEY" });
  const prior = idem.get(`${req.url}:${key}`);
  if (prior) return send(res, prior.status, prior.body);
  const out = make();
  idem.set(`${req.url}:${key}`, out);
  send(res, out.status, out.body);
}

/** A signed-in call sends cookies, so the browser wants the exact origin back. Only pages on this computer get it. */
function signedInCors(origin: string | undefined): Record<string, string> {
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.exec(origin ?? "");
  if (!local) return {};
  return { "Access-Control-Allow-Origin": `http://${local[1]}${local[2] ?? ""}`, "Access-Control-Allow-Credentials": "true" };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  if (req.method === "OPTIONS") return send(res, 204, undefined);
  try {
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, { ok: true, server: "mock-coordinator", provenance: "sample" });
    }
    // Lets the live shell connect, with no job to follow.
    if (req.method === "GET" && url.pathname === "/providers") return send(res, 200, wireProviders);
    if (req.method === "GET" && url.pathname === "/jobs") return send(res, 200, []);
    // The same shapes the deployed coordinator answers with, so /status and /admin load against the mock (ticket P1).
    if (req.method === "GET" && url.pathname === "/readyz") {
      return send(res, 200, { status: "ready", checks: { database: { ok: true, detail: "mock" }, artifacts: { ok: true, detail: "mock" } } });
    }
    if (req.method === "GET" && url.pathname === "/fees") return send(res, 200, { protocol_fee: null });
    // Platform account routes (/v1, ticket C5), so /settings renders in tests: a signed-in demo person with no team yet.
    if (url.pathname === "/v1/me" && (req.method === "GET" || req.method === "OPTIONS")) {
      // The web app sends the session cookie (credentials: "include"), so a wildcard origin isn't allowed: echo it.
      res.writeHead(req.method === "OPTIONS" ? 204 : 200, {
        "Content-Type": "application/json",
        ...signedInCors(req.headers.origin),
        Vary: "Origin",
      });
      return res.end(req.method === "OPTIONS" ? "" : JSON.stringify({ user_id: "u_demo", email: "demo@example.com", name: null, orgs: [] }));
    }
    // Public site config (GET /v1/config): the plans page stays hidden, as on a fresh server.
    if (url.pathname === "/v1/config" && req.method === "GET") return send(res, 200, { plans_visible: false });
    // Public recipe list (GET /v1/recipes), so /train renders in local e2e runs with real recipe ids and texts from the repo.
    if (url.pathname === "/v1/recipes" && (req.method === "GET" || req.method === "OPTIONS")) {
      const recipes = [
        {
          recipe_id: "ticket-sorter-hinglish",
          title: "Sort support tickets (Hinglish)",
          task: "classification",
          columns: { input: "text", answer: "label" },
          labels: ["complaint", "order", "question", "refund", "other"],
          metric: "accuracy",
          floor: 0.8,
          quality_terms: "At least 80% of your 20 test examples answered correctly; the model must also perform better than the untrained base",
        },
        {
          recipe_id: "review-sentiment",
          title: "Review sentiment",
          task: "classification",
          columns: { input: "text", answer: "label" },
          labels: ["positive", "negative", "neutral"],
          metric: "accuracy",
          floor: 0.8,
          quality_terms: "At least 80% of your 20 test examples answered correctly; the model must also perform better than the untrained base",
        },
      ];
      res.writeHead(req.method === "OPTIONS" ? 204 : 200, {
        "Content-Type": "application/json",
        ...signedInCors(req.headers.origin),
        Vary: "Origin",
      });
      return res.end(req.method === "OPTIONS" ? "" : JSON.stringify(recipes));
    }
    // Sample models in the shape of GET /v1/orgs/{org_id}/models (v1_customer_jobs.py): newest first, without the serving state.
    if (/^\/v1\/orgs\/[^/]+\/models$/.test(url.pathname) && (req.method === "GET" || req.method === "OPTIONS")) {
      res.writeHead(req.method === "OPTIONS" ? 204 : 200, {
        "Content-Type": "application/json",
        ...signedInCors(req.headers.origin),
        Vary: "Origin",
      });
      return res.end(
        req.method === "OPTIONS"
          ? ""
          : JSON.stringify([
              {
                model_id: "00000000-0000-4000-8000-000000000101",
                job_id: "00000000-0000-4000-8000-000000000101",
                state: "SETTLED",
                stage: "passed",
                recipe_id: "ticket-sorter-hinglish",
                recipe_title: "Support ticket sorter (Hinglish)",
                base_model: "Qwen/Qwen2.5-0.5B-Instruct",
                steps_done: 60,
                total_steps: 60,
                moved_devices: 1,
                quality: { metric: "accuracy", floor: 0.8, score: 0.86, passed: true },
                model_ready: true,
                finished_at: "2026-12-05T10:00:00+00:00",
                timing: { waiting_for_device: false, training_seconds: 185.0, steps_per_second: 0.32, checking_seconds: null, checks_answered: 2, check_progress: null },
                payment: { order_id: "ord_sample_01", status: "SETTLED", amount_paise: 118000 },
              },
              {
                model_id: "00000000-0000-4000-8000-000000000102",
                job_id: "00000000-0000-4000-8000-000000000102",
                state: "COMPLETED",
                stage: "checking",
                recipe_id: "review-sentiment",
                recipe_title: "Review sentiment",
                base_model: "Qwen/Qwen2.5-0.5B-Instruct",
                steps_done: 40,
                total_steps: 40,
                moved_devices: 0,
                quality: { metric: "accuracy", floor: 0.8, score: 0.9, passed: true },
                model_ready: true,
                finished_at: null,
                timing: { waiting_for_device: false, training_seconds: 112.4, steps_per_second: 0.36, checking_seconds: null, checks_answered: 1, check_progress: null },
                payment: { order_id: "ord_sample_02", status: "HELD", amount_paise: 94400 },
              },
            ]),
      );
    }
    // The owner's admin API (ticket C26), so /admin renders its owner view in tests: the demo person is the owner here.
    if (url.pathname.startsWith("/v1/admin/") && req.method === "GET") {
      const now = new Date().toISOString();
      const fixtures: Record<string, unknown> = {
        // Already opened with a passkey, so the page inside renders.
        "/v1/admin/lock": { state: "open", email: "demo@example.com", passkeys: [] },
        "/v1/admin/overview": { people: 1, teams: 1, teams_paused: 0, orders: {}, bulk_runs_active: 0, paused: [], refused_today: 0 },
        "/v1/admin/orgs": [{ org_id: "org-demo", name: "Sharma Electronics", members: 2, active_keys: 1, created_at: now }],
        "/v1/admin/jobs": [{ job_id: "00000000-0000-4000-8000-000000000001", state: "RUNNING", budget_usdc: "12.5", created_at: now }],
        "/v1/admin/providers": [],
        "/v1/admin/payments": [],
        "/v1/admin/orders": [],
        "/v1/admin/audit": [],
      };
      const body = fixtures[url.pathname];
      res.writeHead(body === undefined ? 404 : 200, {
        "Content-Type": "application/json",
        ...signedInCors(req.headers.origin),
        Vary: "Origin",
      });
      return res.end(JSON.stringify(body ?? { error: "NOT_FOUND", detail: "Not found." }));
    }
    // An empty event index synced to block 60,000,000: the head of the fake chain in e2e/fake-chain.ts (FAKE_BLOCK),
    // so /chain takes the index path in browser tests. Against the real chain it is too far behind and the page scans instead.
    if (req.method === "GET" && url.pathname === "/chain/logs") return send(res, 200, { synced_to: 60_000_000, logs: [] });
    if (req.method === "GET" && url.pathname === "/settlements") {
      if (SETTLE_PAGING === "missing") return send(res, 404, { detail: "Not Found" });
      const limit = Math.min(100, Number(url.searchParams.get("limit") ?? 50));
      const offset = SETTLE_PAGING === "ignore" ? 0 : Number(url.searchParams.get("offset") ?? 0);
      console.log(`[mock] GET /settlements limit=${limit} offset=${offset}`);
      return send(res, 200, settlements.slice(offset, offset + limit));
    }
    if (req.method === "POST" && url.pathname === "/jobs") {
      const body = (await readJson(req)) as { workload?: unknown; policy?: unknown; budget_usdc?: string } | null;
      if (!body?.workload || !body?.policy || !body?.budget_usdc) return send(res, 422, { error: "INVALID_JOB_SPEC" });
      return idempotent(req, res, () => {
        const job_id = `job-${randomUUID().slice(0, 8)}`;
        jobs.set(job_id, { state: "OPEN" });
        console.log(`[mock] POST /jobs → ${job_id}`);
        return {
          status: 201,
          body: {
            job_id,
            onchain_id: "0x" + randomBytes(32).toString("hex"),
            state: "OPEN",
            spec_hash: sha(body.workload),
            policy_hash: sha(body.policy),
            next: { action: "createJob", contract: null },
            mock: true,
          },
        };
      });
    }
    const activate = url.pathname.match(/^\/jobs\/([^/]+)\/activate$/);
    if (req.method === "POST" && activate) {
      return idempotent(req, res, () => {
        const job = jobs.get(activate[1]);
        if (!job) return { status: 404, body: { error: "JOB_NOT_FOUND" } };
        job.state = "ASSIGNED";
        console.log(`[mock] activate ${activate[1]}`);
        return { status: 202, body: { job_id: activate[1], state: "ASSIGNED", mock: true } };
      });
    }
    if (req.method === "POST" && url.pathname === "/demo/faults") {
      const body = (await readJson(req)) as { job_id?: string; kind?: string } | null;
      if (!body?.kind) return send(res, 422, { error: "MISSING_FAULT_KIND" });
      return idempotent(req, res, () => {
        console.log(`[mock] fault ${body.kind} on ${body.job_id} (the sample stream already contains its own kill)`);
        return { status: 202, body: { fault_id: randomUUID(), applied_at: null, label: "INJECTED", mock: true } };
      });
    }
    // The live page's poll (RealLiveSource) follows the job it was told to follow: without this route the
    // poll 404s, follow() never runs, and the event socket is never opened at all. Any id answers with the
    // sample job, as the stream below does for any /ws/jobs/<id>.
    const jobRoute = url.pathname.match(/^\/jobs\/([^/]+)$/);
    if (req.method === "GET" && jobRoute) {
      const id = decodeURIComponent(jobRoute[1]);
      const created = jobs.get(id);
      return send(res, 200, { job_id: id, state: created?.state ?? "RUNNING", budget_usdc: SAMPLE_BUDGET_USDC });
    }
    // The fill backstop: what the poll carries when the socket is blocked. Only the events the stream
    // has reached by now — the whole recording at once would jump the page straight to the settled end.
    // The clock starts with the first socket or the first poll, so a page whose socket is blocked still moves on.
    const timelineRoute = url.pathname.match(/^\/jobs\/([^/]+)\/timeline$/);
    if (req.method === "GET" && timelineRoute) {
      const id = decodeURIComponent(timelineRoute[1]);
      const after = Number(url.searchParams.get("after") ?? 0);
      streamStartWall ??= Date.now();
      const elapsed = (Date.now() - streamStartWall) * SPEED;
      return send(
        res,
        200,
        wireTemplates
          .filter((w) => w.id > after && Date.parse(w.ts) - t0 - streamStartOffset <= elapsed)
          .map((w) => wireEvent(w, id)),
      );
    }
    send(res, 404, { error: "NOT_FOUND" });
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : "BAD_REQUEST" });
  }
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const match = url.pathname.match(/^\/ws\/jobs\/([^/]+)$/);
  if (!match) return socket.destroy();
  // RealLiveSource resumes with ?after=<last wire id>; the old LiveSource dialect used ?after_seq=<last seq>.
  const after = Number(url.searchParams.get("after") ?? url.searchParams.get("after_seq") ?? 0);
  wss.handleUpgrade(req, socket, head, (ws) =>
    stream(ws, Number.isFinite(after) ? after : 0, decodeURIComponent(match[1])),
  );
});

function stream(ws: WebSocket, afterId: number, jobId: string) {
  ws.send(JSON.stringify({ kind: "hello", server: "mock-coordinator", provenance: "sample" }));
  let i = wireTemplates.findIndex((w) => w.id > afterId);
  if (i === -1) return; // nothing new; keep the socket open
  if (streamStartWall === null) streamStartWall = Date.now();
  console.log(`[mock] client connected, streaming from wire id ${wireTemplates[i].id} for ${jobId}`);
  const startWall = Date.now();
  const startOffset = Date.parse(wireTemplates[i].ts) - t0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = () => {
    const elapsed = (Date.now() - startWall) * SPEED;
    // One frame per event: the live page wraps each frame in [event] and drops anything without a numeric
    // id, so sending a batch as one array frame would lose the whole batch.
    while (i < wireTemplates.length && Date.parse(wireTemplates[i].ts) - t0 - startOffset <= elapsed) {
      const w = wireTemplates[i++];
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(wireEvent(w, jobId)));
    }
    if (i < wireTemplates.length) {
      const wait = (Date.parse(wireTemplates[i].ts) - t0 - startOffset - elapsed) / SPEED;
      timer = setTimeout(tick, Math.max(0, wait));
    } else console.log("[mock] stream finished");
  };
  tick();

  const drop = DROP_EVERY_S > 0 ? setTimeout(() => ws.terminate(), DROP_EVERY_S * 1000) : null;
  ws.on("close", () => {
    if (timer) clearTimeout(timer);
    if (drop) clearTimeout(drop);
  });
}

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MOCK coordinator on http://127.0.0.1:${PORT}  (speed ${SPEED}x${DROP_EVERY_S ? `, drop every ${DROP_EVERY_S}s` : ""})`);
  console.log("Streams the SAMPLE recording. Not real data.");
});

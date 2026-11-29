import { config } from "@/lib/config";
import { PlatformError } from "@/lib/platform/api";

/*
 * The assistant (ekido-platform: POST /v1/assistant/messages). It names one of the recipes for a job described in plain words.
 * It runs on our own server's CPU, so an answer can take a while: this call waits much longer than the others.
 */
export type AssistantReply = {
  reply: string;
  conversation_id?: string;
  proposal?: { recipe_id: string; next: "upload" | "quote" };
};

export async function askAssistant(orgId: string, message: string, conversationId?: string): Promise<AssistantReply> {
  let response: Response;
  try {
    response = await fetch(`${config.coordinatorUrl.replace(/\/$/, "")}/v1/assistant/messages`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, org_id: orgId, ...(conversationId ? { conversation_id: conversationId } : {}) }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new PlatformError(0, "OFFLINE", "Couldn't reach Ekido. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.error === "string" ? data.error : `HTTP_${response.status}`;
    throw new PlatformError(response.status, code, typeof data?.detail === "string" ? data.detail : "Something went wrong. Try again.");
  }
  return data as AssistantReply;
}

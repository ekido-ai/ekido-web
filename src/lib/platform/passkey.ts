/*
 * Passkeys in the browser, for the admin area. The Platform makes the question and checks the answer (ekido-platform,
 * admin_lock.py); here it is only turned into what the browser wants and back. The browser itself refuses to answer for
 * any site but the one the passkey was made on.
 */

type Json = Record<string, unknown>;
type Descriptor = { type: "public-key"; id: string; transports?: AuthenticatorTransport[] };

const toBytes = (text: string) => {
  const base = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base + "=".repeat((4 - (base.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const toText = (raw: ArrayBuffer) =>
  btoa(Array.from(new Uint8Array(raw), (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const descriptors = (list: unknown) => ((list as Descriptor[]) ?? []).map((d) => ({ ...d, id: toBytes(d.id) }));

/** Nobody answered, the person pressed cancel, or this device has no passkey that fits. The browser doesn't say which. */
export class PasskeyCancelled extends Error {}

export const passkeysWork = () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

async function ask<T extends AuthenticatorResponse>(run: () => Promise<Credential | null>): Promise<PublicKeyCredential & { response: T }> {
  try {
    const found = await run();
    if (found) return found as PublicKeyCredential & { response: T };
  } catch (e) {
    if (!(e instanceof DOMException) || !["NotAllowedError", "AbortError"].includes(e.name)) throw e;
  }
  throw new PasskeyCancelled();
}

const answer = (credential: PublicKeyCredential, response: Json) => ({
  id: credential.id,
  rawId: toText(credential.rawId),
  type: credential.type,
  clientExtensionResults: {},
  response,
});

export async function createPasskey(options: Json): Promise<Json> {
  const user = options.user as Json;
  const made = await ask<AuthenticatorAttestationResponse>(() =>
    navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge as string),
        user: { ...user, id: toBytes(user.id as string) },
        excludeCredentials: descriptors(options.excludeCredentials),
      } as unknown as PublicKeyCredentialCreationOptions,
    }),
  );
  return answer(made, { clientDataJSON: toText(made.response.clientDataJSON), attestationObject: toText(made.response.attestationObject) });
}

export async function answerWithPasskey(options: Json): Promise<Json> {
  const used = await ask<AuthenticatorAssertionResponse>(() =>
    navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge as string),
        allowCredentials: descriptors(options.allowCredentials),
      } as unknown as PublicKeyCredentialRequestOptions,
    }),
  );
  const r = used.response;
  return answer(used, {
    clientDataJSON: toText(r.clientDataJSON),
    authenticatorData: toText(r.authenticatorData),
    signature: toText(r.signature),
    userHandle: r.userHandle ? toText(r.userHandle) : null,
  });
}

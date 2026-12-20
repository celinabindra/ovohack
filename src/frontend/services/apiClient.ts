import type { paths } from "../models/api.generated.ts";
import { toWorkspaceData } from "../models/workspace.ts";

export class Conflict extends Error {}

export class SignedOut extends Error {}
let context: Record<string, string> = {};
export function selectWorkspace(account: string, workspace: string) {
  context = { "X-Account": account, "X-Workspace": workspace };
}

export async function downloadFile(uid: string, mid: string, index: number) {
  const response = await fetch("/api/messages/" + encodeURIComponent(uid) + "/attachments/" +
    encodeURIComponent(mid) + "/" + index, { headers: context, cache: "no-store" });
  if (!response.ok) throw Error("Attachment unavailable. Check the mailbox connection.");
  return response.blob();
}

type Json<T> = T extends { content: { "application/json": infer Data } } ? Data : never;
type Result<T> = T extends { responses: { 200: infer Ok } } ? Json<Ok> : never;
type Params<T> = T extends { parameters: { path: infer P } } ? [params: P] : [];
type Body<T> = T extends { requestBody: infer B } ? [body: Json<B>] : [];

export async function request<P extends keyof paths, M extends keyof paths[P] & string>(
  route: P, method: M, ...args: [...Params<paths[P][M]>, ...Body<paths[P][M]>]
): Promise<Result<paths[P][M]>> {
  const params = route.includes("{") ? args.shift() as Record<string, string> : {};
  const path = route.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(params[key]));
  const [body] = args;
  const response = await fetch(path, {
    method: method.toUpperCase(),
    cache: "no-store",
    headers: {
      "X-Deal-Desk": "1",
      ...(path.startsWith("/api/auth/") ? {} : context),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    if (response.status === 401) throw new SignedOut(result?.detail ?? "Sign in again.");
    const detail = Array.isArray(result?.detail) ? result.detail[0]?.msg : result?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : (detail?.message ?? "Workspace unavailable. Check your server or credentials.");
    if (response.status === 409 || response.status === 422) throw new Conflict("Conflict. " + message);
    throw Error(message);
  }
  return result;
}

export async function readWorkspace() {
  const page = await request("/api/workspace", "get");
  if (!Array.isArray(page.messages) || !page.account || !Array.isArray(page.profiles))
    throw Error("Invalid workspace response.");
  return toWorkspaceData(page);
}

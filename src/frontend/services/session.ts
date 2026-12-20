import { hasPending } from "./editQueue";
import { request } from "./apiClient";

export function switchWorkspace(id: string) {
  if (hasPending()) throw Error("Wait for edits to save before switching workspaces.");
  sessionStorage.setItem("workspace", id);
  location.replace("/inbox");
}

export async function signOut() {
  if (hasPending()) throw Error("Wait for edits to save before signing out.");
  await request("/api/auth/logout", "post");
  sessionStorage.removeItem("workspace");
  location.replace("/inbox");
}

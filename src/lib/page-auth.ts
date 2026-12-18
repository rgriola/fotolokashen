import { cookies } from "next/headers";
import { authenticateToken } from "@/lib/api-middleware";

export async function getPageViewer() {
  const token = (await cookies()).get("auth_token")?.value ?? null;
  const result = await authenticateToken(token);
  if (result.status === 503) {
    throw new Error("Could not verify the current session");
  }
  return result.authorized && result.user ? result.user : null;
}

export async function getPageViewerId(): Promise<number | null> {
  return (await getPageViewer())?.id ?? null;
}

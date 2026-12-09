import { rateLimitRetryMessage } from "@/lib/photo-upload-client";
import { TOAST } from "@/lib/constants/messages";

export async function deletePhotoRecord(id: number): Promise<void> {
  const response = await fetch(`/api/photos/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (response.ok) return;
  if (response.status === 429) throw new Error(rateLimitRetryMessage(response));
  const body: unknown = await response.json().catch(() => null);
  const message =
    body && typeof body === "object" && "error" in body
      ? body.error
      : undefined;
  throw new Error(
    typeof message === "string" && message.trim()
      ? message
      : TOAST.PHOTO.DELETE_FAILED,
  );
}

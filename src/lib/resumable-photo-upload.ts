import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

interface UploadCallbacks {
  started: (photo: CachedPhoto) => void;
  succeeded: (photo: CachedPhoto, result: UploadedPhotoData) => void;
  failed: (photo: CachedPhoto, error: unknown) => void;
}

export async function uploadCachedPhotos(
  photos: CachedPhoto[],
  completed: Map<string, UploadedPhotoData>,
  upload: (photo: CachedPhoto) => Promise<UploadedPhotoData>,
  callbacks: UploadCallbacks,
): Promise<UploadedPhotoData[]> {
  const results: UploadedPhotoData[] = [];
  for (const photo of photos) {
    let result = completed.get(photo.id);
    if (!result) {
      callbacks.started(photo);
      try {
        result = await upload(photo);
        completed.set(photo.id, result);
        callbacks.succeeded(photo, result);
      } catch (error) {
        callbacks.failed(photo, error);
        throw error;
      }
    }
    results.push({
      ...result,
      isPrimary: photo.isPrimary,
      caption: photo.caption,
    });
  }
  return results;
}

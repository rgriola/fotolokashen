import { FOLDER_PATHS } from "@/lib/constants/upload";
import { getStorageFileDetails } from "@/lib/storage";

export interface PhotoUploadReference {
  fileId: unknown;
  filePath: unknown;
}

export function isUploaderPhotoPath(filePath: string, userId: number): boolean {
  const folder = `${FOLDER_PATHS.userPhotos(userId)}/`;
  if (!filePath.startsWith(folder)) return false;
  const uploadedName = filePath.slice(folder.length);
  return (
    uploadedName !== "." &&
    uploadedName !== ".." &&
    !uploadedName.includes("/") &&
    /^[A-Za-z0-9._-]+$/.test(uploadedName)
  );
}

async function photoUploadBelongsToUser(
  { fileId, filePath }: PhotoUploadReference,
  userId: number,
): Promise<boolean> {
  if (
    typeof fileId !== "string" ||
    !fileId ||
    typeof filePath !== "string" ||
    !filePath
  ) {
    return false;
  }

  const storedFile = await getStorageFileDetails(fileId);
  return (
    storedFile !== null &&
    storedFile.fileId === fileId &&
    storedFile.filePath === filePath &&
    storedFile.fileType === "image" &&
    isUploaderPhotoPath(storedFile.filePath, userId)
  );
}

export async function photoUploadsBelongToUser(
  references: PhotoUploadReference[],
  userId: number,
): Promise<boolean> {
  const batchSize = 5;
  for (let index = 0; index < references.length; index += batchSize) {
    const batch = references.slice(index, index + batchSize);
    const results = await Promise.all(
      batch.map((reference) => photoUploadBelongsToUser(reference, userId)),
    );
    if (!results.every(Boolean)) return false;
  }
  return true;
}

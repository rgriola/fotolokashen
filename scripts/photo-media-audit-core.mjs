function isUploaderPhotoPath(filePath, userId) {
  return new RegExp(
    `^/(?:development|production)/users/${userId}/photos/[A-Za-z0-9._-]+$`,
  ).test(filePath);
}

async function auditPhoto(photo, duplicateFileId, getStorageFileDetails) {
  if (!photo.imagekitFileId) return { photoId: photo.id, status: "pending" };
  if (!Number.isSafeInteger(photo.userId) || photo.userId <= 0) {
    return { photoId: photo.id, status: "missing-uploader" };
  }
  if (!photo.imagekitFilePath) {
    return { photoId: photo.id, status: "missing-database-path" };
  }
  if (duplicateFileId) {
    return { photoId: photo.id, status: "duplicate-file-id" };
  }

  let storedFile;
  try {
    storedFile = await getStorageFileDetails(photo.imagekitFileId);
  } catch (error) {
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "$ResponseMetadata" in error &&
      typeof error.$ResponseMetadata === "object" &&
      error.$ResponseMetadata !== null &&
      "statusCode" in error.$ResponseMetadata &&
      Number.isInteger(error.$ResponseMetadata.statusCode)
        ? error.$ResponseMetadata.statusCode
        : null;
    return {
      photoId: photo.id,
      status:
        statusCode && statusCode >= 400 && statusCode <= 599
          ? `storage-error-${statusCode}`
          : "storage-error",
    };
  }

  if (!storedFile) return { photoId: photo.id, status: "storage-file-missing" };
  if (
    storedFile.fileId !== photo.imagekitFileId ||
    typeof storedFile.filePath !== "string" ||
    typeof storedFile.fileType !== "string"
  ) {
    return { photoId: photo.id, status: "invalid-storage-metadata" };
  }
  if (storedFile.fileType !== "image") {
    return { photoId: photo.id, status: "not-an-image" };
  }
  if (storedFile.filePath !== photo.imagekitFilePath) {
    return { photoId: photo.id, status: "path-mismatch" };
  }
  if (!isUploaderPhotoPath(storedFile.filePath, photo.userId)) {
    return { photoId: photo.id, status: "not-in-uploader-folder" };
  }

  return { photoId: photo.id, status: "verified" };
}

export async function auditPhotoReferences(
  photos,
  getStorageFileDetails,
  concurrency = 2,
) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error("Concurrency must be a positive integer");
  }

  const fileIdCounts = new Map();
  for (const photo of photos) {
    if (photo.imagekitFileId) {
      fileIdCounts.set(
        photo.imagekitFileId,
        (fileIdCounts.get(photo.imagekitFileId) ?? 0) + 1,
      );
    }
  }

  const results = new Array(photos.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, photos.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < photos.length) {
        const index = nextIndex++;
        const photo = photos[index];
        results[index] = await auditPhoto(
          photo,
          (fileIdCounts.get(photo.imagekitFileId) ?? 0) > 1,
          getStorageFileDetails,
        );
      }
    }),
  );

  const counts = {};
  for (const result of results) {
    counts[result.status] = (counts[result.status] ?? 0) + 1;
  }

  return {
    total: photos.length,
    counts,
    findings: results.filter((result) => result.status !== "verified"),
  };
}

/**
 * Photo Cache Types
 *
 * Types for managing photos in browser cache before uploading to ImageKit
 */

import type { PhotoExifPayload } from "@/lib/photo-exif-payload";
import type { PhotoMetadata } from "@/lib/photo-utils";

export interface CachedPhoto {
  // Unique identifier for this cached photo
  id: string;

  // File information
  file: File;
  preview: string; // Object URL or Base64 for preview

  // Metadata
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  width?: number;
  height?: number;

  // UI state
  isPrimary: boolean;
  caption?: string;

  // Upload tracking
  uploading: boolean;
  uploadProgress: number; // 0-100
  error?: string;

  // EXIF from the original file, sent as the upload `metadata` field
  uploadMetadata?: Record<string, unknown>;

  // ImageKit response (populated after upload)
  imagekitFileId?: string;
  imagekitFilePath?: string;
  url?: string;
}

export interface UploadedPhotoData extends PhotoExifPayload {
  imagekitFileId: string;
  imagekitFilePath: string;
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  width?: number;
  height?: number;
  url: string;
  isPrimary: boolean;
  caption?: string;
}

export interface PhotoCacheManagerResult {
  cachedPhotos: CachedPhoto[];
  addPhoto: (
    file: File,
    options?: { metadata?: PhotoMetadata },
  ) => Promise<void>;
  removePhoto: (id: string) => void;
  updateCaption: (id: string, caption: string) => void;
  setPrimary: (id: string | null) => void;
  uploadAllToImageKit: (placeId?: string) => Promise<UploadedPhotoData[]>;
  clearCache: () => void;
  isUploading: boolean;
  hasPhotos: boolean;
}

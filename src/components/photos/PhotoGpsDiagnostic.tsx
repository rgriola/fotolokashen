"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  createPhotoDownloadUrl,
  inspectPhotoGps,
  PhotoGpsDiagnosticError,
  type PhotoGpsDiagnostic as DiagnosticResult,
} from "@/lib/photo-gps-diagnostic";

export function PhotoGpsDiagnostic() {
  const [result, setResult] = useState<DiagnosticResult | null>(null);
  const [status, setStatus] = useState<"idle" | "reading" | "error">("idle");
  const [fileInfo, setFileInfo] = useState<{
    type: string;
    size: number;
  } | null>(null);
  const [failureStage, setFailureStage] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const downloadUrlRef = useRef<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    return () => {
      if (downloadUrlRef.current) {
        URL.revokeObjectURL(downloadUrlRef.current);
      }
    };
  }, []);

  async function handleSelect(file: File | undefined) {
    const currentRequest = ++requestId.current;
    setResult(null);
    setSelectedFile(file ?? null);
    if (downloadUrlRef.current) {
      URL.revokeObjectURL(downloadUrlRef.current);
    }
    const url = file ? createPhotoDownloadUrl(file) : null;
    downloadUrlRef.current = url;
    setDownloadUrl(url);
    setFailureStage(null);
    setFileInfo(
      file ? { type: file.type || "Unknown", size: file.size } : null,
    );
    if (!file) {
      setStatus("idle");
      return;
    }

    setStatus("reading");
    try {
      const diagnostic = await inspectPhotoGps(file);
      if (currentRequest !== requestId.current) return;
      setResult(diagnostic);
      setStatus("idle");
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setFailureStage(
        error instanceof PhotoGpsDiagnosticError
          ? error.stage
          : "Unknown stage",
      );
      setStatus("error");
    }
  }

  return (
    <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer font-medium">
        Photo GPS diagnostic (temporary)
      </summary>
      <div className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          Select the same photo in each browser to compare. This check stays on
          your device; it does not upload the photo or show coordinates.
        </p>
        <label className="block text-sm font-medium" htmlFor="gps-diagnostic">
          Choose a photo to inspect
        </label>
        <input
          id="gps-diagnostic"
          type="file"
          accept="image/*"
          className="block w-full text-sm"
          onChange={(event) => {
            void handleSelect(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {selectedFile && downloadUrl && (
          <div className="space-y-2">
            <Button variant="outline" asChild>
              <a href={downloadUrl} download={selectedFile.name}>
                Save selected file
              </a>
            </Button>
            <p className="text-sm text-muted-foreground">
              Saves the exact file the browser provided, without conversion.
              This copy may contain private photo and location metadata; share
              only a non-sensitive test photo.
            </p>
          </div>
        )}
        <div aria-live="polite" className="text-sm">
          {fileInfo && (
            <div className="space-y-1">
              <p>File type: {fileInfo.type}</p>
              <p>File size: {fileInfo.size.toLocaleString()} bytes</p>
            </div>
          )}
          {status === "reading" && <p>Reading photo metadata...</p>}
          {status === "error" && (
            <div className="space-y-1">
              <p className="text-destructive">
                Could not read this photo&apos;s metadata.
              </p>
              <p>Failed step: {failureStage}</p>
              <p className="text-muted-foreground">
                GPS status is unknown because the check failed.
              </p>
            </div>
          )}
          {result && (
            <div className="space-y-1">
              <p>EXIF metadata detected: {result.exifFound ? "Yes" : "No"}</p>
              <p>
                GPS latitude tag detected: {result.latitudeFound ? "Yes" : "No"}
              </p>
              <p>
                GPS longitude tag detected:{" "}
                {result.longitudeFound ? "Yes" : "No"}
              </p>
              <p className="text-muted-foreground">
                &quot;No&quot; means this reader did not detect the tag in the
                file provided by the browser.
              </p>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

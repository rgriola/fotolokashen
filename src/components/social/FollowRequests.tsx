"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  fetchFollowRequests,
  watchFollowRequests,
  type FollowRequest,
  type FollowRequestPage,
} from "@/lib/follow-request-polling";

export function FollowRequests({
  onChanged,
  onAvailabilityChange,
}: {
  onChanged: () => void;
  onAvailabilityChange: (enabled: boolean) => void;
}) {
  const [requests, setRequests] = useState<FollowRequest[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadedPageCount = useRef(1);

  const applyPage = useCallback(
    (data: FollowRequestPage | null, cursor: number | null) => {
      setEnabled(data !== null);
      onAvailabilityChange(data !== null);
      if (data) {
        setRequests((previous) =>
          cursor === null ? data.requests : [...previous, ...data.requests],
        );
        setNextCursor(data.nextCursor);
      }
    },
    [onAvailabilityChange],
  );

  const applyPages = useCallback(
    (pages: FollowRequestPage[] | null) => {
      const firstPage = pages?.[0] ?? null;
      setEnabled(firstPage !== null);
      onAvailabilityChange(firstPage !== null);
      if (pages) {
        setRequests(pages.flatMap((page) => page.requests));
        setNextCursor(pages.at(-1)?.nextCursor ?? null);
      }
    },
    [onAvailabilityChange],
  );

  useEffect(() => {
    const watcher = watchFollowRequests({
      getPageCount: () => loadedPageCount.current,
      onPages: (pages) => {
        setError(null);
        applyPages(pages);
      },
      onError: (error) => {
        console.error("Could not load follow requests:", error);
        setError("Could not load follow requests.");
      },
      onSettled: () => setLoading(false),
    });
    return () => watcher.stop();
  }, [applyPages]);

  const load = async (cursor: number | null) => {
    setError(null);
    setLoading(true);
    try {
      const data = await fetchFollowRequests(cursor);
      if (cursor !== null && data) loadedPageCount.current += 1;
      applyPage(data, cursor);
    } catch (error) {
      console.error("Could not load follow requests:", error);
      setError("Could not load follow requests.");
    } finally {
      setLoading(false);
    }
  };

  const resolve = async (id: number, action: "approve" | "reject") => {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/v1/users/me/follow-requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) throw new Error("Could not update follow request.");
      setRequests((previous) => previous.filter((item) => item.id !== id));
      onChanged();
    } catch (error) {
      console.error("Could not update follow request:", error);
      setError("Could not update follow request. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  if (!enabled && !error) return null;
  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-4"
      aria-labelledby="follow-requests-heading"
    >
      <h2 id="follow-requests-heading">Follow requests</h2>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!loading && requests.length === 0 && nextCursor === null && (
        <p className="text-muted-foreground">No pending requests.</p>
      )}
      {requests.map(({ id, requester }) => (
        <div key={id} className="flex flex-wrap items-center gap-2">
          <Link
            className="min-w-0 flex-1 text-primary hover:underline"
            href={`/${requester.username}`}
          >
            {[requester.firstName, requester.lastName]
              .filter(Boolean)
              .join(" ") || requester.username}{" "}
            (@{requester.username})
          </Link>
          <Button
            size="sm"
            disabled={busyId !== null}
            onClick={() => resolve(id, "approve")}
            aria-label={`Approve ${requester.username}`}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busyId !== null}
            onClick={() => resolve(id, "reject")}
            aria-label={`Reject ${requester.username}`}
          >
            Reject
          </Button>
        </div>
      ))}
      {loading && (
        <p role="status" className="text-muted-foreground">
          Loading requests...
        </p>
      )}
      {error && (
        <Button
          variant="outline"
          onClick={() => {
            void load(null);
          }}
          disabled={loading}
        >
          Retry
        </Button>
      )}
      {nextCursor !== null && (
        <Button
          variant="outline"
          onClick={() => {
            void load(nextCursor);
          }}
          disabled={loading}
        >
          Load more
        </Button>
      )}
    </section>
  );
}

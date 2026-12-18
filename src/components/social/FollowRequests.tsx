"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

interface FollowRequest {
  id: number;
  requester: {
    username: string;
    firstName: string | null;
    lastName: string | null;
  };
}

type RequestPage = {
  requests: FollowRequest[];
  nextCursor: number | null;
};

async function fetchRequests(
  cursor: number | null,
  signal?: AbortSignal,
): Promise<RequestPage | null> {
  const suffix = cursor === null ? "" : `?cursor=${cursor}`;
  const response = await fetch(`/api/v1/users/me/follow-requests${suffix}`, {
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not load follow requests.");
  return response.json();
}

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

  const applyPage = useCallback(
    (data: RequestPage | null, cursor: number | null) => {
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

  useEffect(() => {
    const controller = new AbortController();
    fetchRequests(null, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) applyPage(data, null);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          console.error("Could not load follow requests:", error);
          setError("Could not load follow requests.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applyPage]);

  const load = async (cursor: number | null) => {
    setError(null);
    setLoading(true);
    try {
      applyPage(await fetchRequests(cursor), cursor);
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
      {error && !enabled && (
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

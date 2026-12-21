"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import { Loader2 } from "lucide-react";
import {
  FOLLOW_APPROVAL_HEADER,
  FOLLOW_APPROVAL_VERSION,
} from "@/lib/follow-approval-contract";

interface FollowButtonProps {
  username: string;
  initialFollowStatus?: boolean;
  initialStatus?: {
    isFollowing: boolean;
    requestPending: boolean;
  };
  variant?: "default" | "compact";
  className?: string;
  onChanged?: () => void;
}

export function FollowButton({
  username,
  initialFollowStatus = false,
  initialStatus,
  variant = "default",
  className = "",
  onChanged,
}: FollowButtonProps) {
  const router = useRouter();
  const [isFollowing, setIsFollowing] = useState(
    initialStatus?.isFollowing ?? initialFollowStatus,
  );
  const [requestPending, setRequestPending] = useState(
    initialStatus?.requestPending ?? false,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const requestVersion = useRef(0);
  const hasInitialStatus = initialStatus !== undefined;

  // Check follow status on mount
  useEffect(() => {
    if (hasInitialStatus) return;

    let active = true;
    const version = requestVersion.current;
    async function checkFollowStatus() {
      try {
        const response = await fetch(
          `/api/v1/users/me/follow-status/${username}`,
        );

        if (response.ok) {
          const data = await response.json();
          if (active && requestVersion.current === version) {
            setIsFollowing(data.isFollowing);
            setRequestPending(data.requestPending === true);
            setStatusUnavailable(false);
          }
        } else if (response.status === 401) {
          if (active && requestVersion.current === version) {
            setStatusUnavailable(false);
          }
        } else {
          throw new Error(`Follow status returned ${response.status}`);
        }
      } catch (error) {
        console.error("Error checking follow status:", error);
        if (active && requestVersion.current === version) {
          setStatusUnavailable(true);
        }
      }
    }

    checkFollowStatus();
    return () => {
      active = false;
    };
  }, [hasInitialStatus, username]);

  const handleFollow = async () => {
    requestVersion.current += 1;
    setIsLoading(true);

    try {
      const endpoint =
        isFollowing || requestPending
          ? `/api/v1/users/${username}/unfollow`
          : `/api/v1/users/${username}/follow`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [FOLLOW_APPROVAL_HEADER]: FOLLOW_APPROVAL_VERSION,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        // Handle errors
        if (response.status === 401) {
          toast.error(TOAST.SOCIAL.LOGIN_REQUIRED);
          router.push("/login");
          return;
        }

        throw new Error(data.error || "Failed to update follow status");
      }

      setIsFollowing(
        !isFollowing && !requestPending && data.status !== "pending",
      );
      setRequestPending(data.status === "pending");
      onChanged?.();

      // Show success message
      toast.success(
        requestPending
          ? "Follow request cancelled"
          : data.status === "pending"
            ? `Follow request sent to @${username}`
            : isFollowing
              ? TOAST.SOCIAL.UNFOLLOWED(username)
              : TOAST.SOCIAL.FOLLOWED(username),
      );

      // Refresh the page to update follower counts
      router.refresh();
    } catch (error) {
      console.error("Error updating follow status:", error);
      toast.error(
        error instanceof Error ? error.message : TOAST.SOCIAL.FOLLOW_FAILED,
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Compact variant for list views
  if (variant === "compact") {
    return (
      <Button
        data-tour="people-follow"
        aria-label={
          requestPending ? `Cancel follow request to @${username}` : undefined
        }
        onClick={handleFollow}
        disabled={isLoading || statusUnavailable}
        size="sm"
        variant={isFollowing || requestPending ? "outline" : "default"}
        className={className}
      >
        {isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <span>
            {statusUnavailable
              ? "Status unavailable"
              : requestPending
                ? "Requested (cancel)"
                : isFollowing
                  ? "Following"
                  : "Follow"}
          </span>
        )}
      </Button>
    );
  }

  // Default variant for profile pages
  return (
    <Button
      aria-label={
        requestPending ? `Cancel follow request to @${username}` : undefined
      }
      onClick={handleFollow}
      disabled={isLoading || statusUnavailable}
      variant={isFollowing || requestPending ? "outline" : "default"}
      className={className}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {isLoading ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          <span>Loading...</span>
        </>
      ) : (
        <span>
          {statusUnavailable
            ? "Status unavailable"
            : requestPending
              ? "Requested (cancel)"
              : isFollowing
                ? isHovered
                  ? "Unfollow"
                  : "Following"
                : "Follow"}
        </span>
      )}
    </Button>
  );
}

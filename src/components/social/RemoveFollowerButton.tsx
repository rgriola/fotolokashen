"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function RemoveFollowerButton({
  username,
  onRemoved,
}: {
  username: string;
  onRemoved: () => void;
}) {
  const [loading, setLoading] = useState(false);

  const remove = async () => {
    setLoading(true);
    try {
      const response = await fetch(
        `/api/v1/users/me/followers/${encodeURIComponent(username)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error("Could not remove follower.");
      toast.success(`Removed @${username} from your followers`);
      onRemoved();
    } catch (error) {
      console.error("Could not remove follower:", error);
      toast.error("Could not remove follower. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          disabled={loading}
          aria-label={`Remove @${username} as a follower`}
        >
          Remove
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove @{username}?</AlertDialogTitle>
          <AlertDialogDescription>
            They will no longer be an approved follower and must request
            approval again to follow you.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void remove()}>
            Remove follower
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

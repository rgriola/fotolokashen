import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import { rateLimitRetryMessage } from "@/lib/photo-upload-client";
import type { Location } from "@/types/location";

export async function deleteLocationRequest(id: number) {
  const response = await fetch(`/api/locations/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok) {
    if (response.status === 429)
      throw new Error(rateLimitRetryMessage(response));
    const error = await response.json();
    throw new Error(
      error.error || error.message || TOAST.LOCATION.DELETE_FAILED,
    );
  }
  return response.json();
}

export function useDeleteLocation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteLocationRequest,
    onMutate: async (id) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["locations"] });

      // Snapshot the previous value
      const previousLocations = queryClient.getQueryData(["locations"]);

      // Optimistically remove from cache
      queryClient.setQueryData(["locations"], (old: any) => {
        if (!old?.locations) return old;

        return {
          ...old,
          locations: old.locations.filter(
            (location: Location) => location.id !== id,
          ),
          total: old.total - 1,
        };
      });

      return { previousLocations };
    },
    onError: (error: Error, variables, context) => {
      // Rollback on error
      if (context?.previousLocations) {
        queryClient.setQueryData(["locations"], context.previousLocations);
      }
      toast.error(error.message || TOAST.LOCATION.DELETE_FAILED);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["locations"] });
      toast.success(TOAST.LOCATION.DELETED);
    },
  });
}

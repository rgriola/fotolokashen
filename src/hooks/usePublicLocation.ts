import { useQuery } from "@tanstack/react-query";
import type { PublicLocation } from "@/hooks/usePublicLocations";
import { useAuth } from "@/lib/auth-context";

export function usePublicLocation(id: number | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["public-location", user?.id, id],
    enabled: id !== null && !!user,
    staleTime: 0,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async ({ signal }): Promise<PublicLocation | null> => {
      const response = await fetch(`/api/locations/public/${id}`, {
        credentials: "include",
        cache: "no-store",
        signal,
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error(`Could not verify public location (${response.status})`);
      }
      const data: { location: PublicLocation } = await response.json();
      if (!data.location || data.location.id !== id) {
        throw new Error("Invalid public location response");
      }
      return data.location;
    },
  });
}

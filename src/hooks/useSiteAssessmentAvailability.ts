import { useQuery } from "@tanstack/react-query";

export function useSiteAssessmentAvailability() {
  return useQuery({
    queryKey: ["site-assessment-availability"],
    queryFn: async () => {
      const response = await fetch("/api/locations?limit=1", {
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok)
        throw new Error("Unable to check site assessment availability");
      const data: unknown = await response.json();
      if (
        typeof data !== "object" ||
        data === null ||
        !("siteAssessmentEnabled" in data) ||
        typeof data.siteAssessmentEnabled !== "boolean"
      ) {
        throw new Error("Invalid site assessment availability response");
      }
      return data.siteAssessmentEnabled;
    },
    staleTime: 10_000,
  });
}

"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import SearchBar from "@/components/search/SearchBar";
import UserSearchCard from "@/components/search/UserSearchCard";
import SearchFilters from "@/components/search/SearchFilters";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Loader2,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PeopleOnboardingProvider } from "@/components/onboarding/PeopleOnboardingProvider";
import Image from "next/image";
import Link from "next/link";
import { FollowButton } from "@/components/social";
import { FollowRequests } from "@/components/social/FollowRequests";
import { RemoveFollowerButton } from "@/components/social/RemoveFollowerButton";

interface SearchResult {
  id: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatar: string | null;
  bio: string | null;
  city: string | null;
  country: string | null;
  matchType: "username" | "bio" | "location" | "geo";
  matchScore?: number;
  context?: string;
}

interface UserData {
  id: number;
  username: string;
  displayName: string;
  avatar: string | null;
  bio: string | null;
  followedAt?: string;
  isFollowing?: boolean;
  requestPending?: boolean;
}

interface ApiResponse {
  following?: UserData[];
  followers?: UserData[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasMore: boolean;
  };
}

interface SearchResponse {
  results: SearchResult[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
    total: number;
  };
  meta: {
    query: string;
    type: string;
    city?: string;
    country?: string;
  };
}

async function fetchConnections(
  username: string,
  kind: "following" | "followers",
  signal: AbortSignal,
): Promise<ApiResponse> {
  const response = await fetch(
    `/api/v1/users/${encodeURIComponent(username)}/${kind}?limit=50`,
    { cache: "no-store", signal },
  );
  if (!response.ok) throw new Error(`Could not load ${kind} (${response.status})`);
  const data: ApiResponse = await response.json();
  if (!Array.isArray(data[kind]) || typeof data.pagination?.total !== "number") {
    throw new Error(`Invalid ${kind} response`);
  }
  return data;
}

function SearchPageInner() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const requestedTab = searchParams.get("tab");
  const initialTab =
    requestedTab === "following" || requestedTab === "followers"
      ? requestedTab
      : "discover";

  const [activeTab, setActiveTab] = useState(initialTab);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState({
    limit: 20,
    offset: 0,
    hasMore: false,
    total: 0,
  });
  const [filters, setFilters] = useState({
    type: "all",
    city: "",
    country: "",
  });
  const [currentQuery, setCurrentQuery] = useState(initialQuery);

  const [approvalEnabled, setApprovalEnabled] = useState(false);
  const followingQuery = useQuery({
    queryKey: ["people-connections", user?.id, user?.username, "following"],
    queryFn: ({ signal }) => {
      if (!user) throw new Error("Cannot load following without an account");
      return fetchConnections(user.username, "following", signal);
    },
    enabled: !!user && activeTab === "following",
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 120_000,
  });
  const followersQuery = useQuery({
    queryKey: ["people-connections", user?.id, user?.username, "followers"],
    queryFn: ({ signal }) => {
      if (!user) throw new Error("Cannot load followers without an account");
      return fetchConnections(user.username, "followers", signal);
    },
    enabled: !!user && activeTab === "followers",
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 120_000,
  });
  const following = followingQuery.data?.following ?? [];
  const followers = followersQuery.data?.followers ?? [];
  const followingTotal = followingQuery.data?.pagination.total ?? 0;
  const followersTotal = followersQuery.data?.pagination.total ?? 0;
  const refreshConnections = () => {
    void queryClient.invalidateQueries({ queryKey: ["people-connections", user?.id] });
  };

  // Onboarding state
  const [peopleOnboardingCompleted, setPeopleOnboardingCompleted] =
    useState(false);

  // Fetch onboarding status
  useEffect(() => {
    if (user?.id) {
      fetch("/api/v1/users/me", {
        credentials: "include",
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.user) {
            setPeopleOnboardingCompleted(
              data.user.peopleOnboardingCompleted ?? false,
            );
          }
        })
        .catch((err) =>
          console.error("Failed to fetch onboarding status:", err),
        );
    }
  }, [user?.id]);

  const handleTourComplete = () => {
    // Update state immediately when tour completes
    setPeopleOnboardingCompleted(true);
  };

  const performSearch = async (
    query: string,
    offset: number = 0,
    append: boolean = false,
  ) => {
    if (query.length < 2) {
      setError("Please enter at least 2 characters");
      return;
    }

    if (append) {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
      setError(null);
    }

    try {
      const params = new URLSearchParams({
        q: query,
        type: filters.type,
        limit: "20",
        offset: offset.toString(),
      });

      if (filters.city) params.append("city", filters.city);
      if (filters.country) params.append("country", filters.country);

      const response = await fetch(`/api/v1/search/users?${params}`);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Search failed");
      }

      const data: SearchResponse = await response.json();

      if (append) {
        setResults((prev) => [...prev, ...data.results]);
      } else {
        setResults(data.results);
      }

      setPagination(data.pagination);
      setCurrentQuery(query);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      if (!append) {
        setResults([]);
      }
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  };

  // Initial search on mount
  useEffect(() => {
    if (initialQuery && activeTab === "discover") {
      performSearch(initialQuery);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-search when filters change
  useEffect(() => {
    if (currentQuery && activeTab === "discover") {
      performSearch(currentQuery);
    }
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearch = (query: string) => {
    performSearch(query);
  };

  const handleLoadMore = () => {
    performSearch(currentQuery, pagination.offset + pagination.limit, true);
  };

  const renderUserCard = (userData: UserData) => {
    const initialStatus =
      activeTab === "following"
        ? { isFollowing: true, requestPending: false }
        : userData.isFollowing === undefined
          ? undefined
          : {
              isFollowing: userData.isFollowing,
              requestPending: userData.requestPending ?? false,
            };

    return (
      <div
        key={userData.id}
        className="flex items-center gap-3 p-4 rounded-lg border bg-card hover:bg-muted/50 transition-colors"
      >
        <Link
          href={`/${userData.username}`}
          className="flex min-w-0 flex-1 items-center gap-3"
        >
          {userData.avatar ? (
            <Image
              src={userData.avatar}
              alt={userData.displayName}
              width={48}
              height={48}
              className="rounded-full"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-sm font-semibold">
              {userData.username.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="font-medium truncate">{userData.displayName}</div>
            <div className="text-sm text-muted-foreground truncate">
              @{userData.username}
            </div>
            {userData.bio && (
              <div className="text-xs text-muted-foreground truncate mt-1">
                {userData.bio}
              </div>
            )}
          </div>
        </Link>
        <FollowButton
          key={`${userData.id}-${initialStatus?.isFollowing}-${initialStatus?.requestPending}`}
          username={userData.username}
          variant="compact"
          initialStatus={initialStatus}
          onChanged={refreshConnections}
        />
        {activeTab === "followers" && approvalEnabled && (
          <RemoveFollowerButton
            username={userData.username}
            onRemoved={refreshConnections}
          />
        )}
      </div>
    );
  };

  return (
    <PeopleOnboardingProvider
      peopleOnboardingCompleted={peopleOnboardingCompleted}
      onTourComplete={handleTourComplete}
    >
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-4xl px-4 py-8">
          {/* Header */}
          <div className="mb-8">
            <h1 className="mb-2 text-3xl font-bold">Friends</h1>
            <p className="text-muted-foreground">
              Manage connections and collaborate
            </p>
          </div>

          {/* Tabs */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="space-y-6"
          >
            <TabsList
              data-tour="people-tabs"
              className="grid w-full grid-cols-3"
            >
              <TabsTrigger value="discover" className="flex items-center gap-2">
                <Search className="w-4 h-4" />
                <span className="hidden sm:inline">Find</span>
              </TabsTrigger>
              <TabsTrigger
                data-tour="people-following-tab"
                value="following"
                className="flex items-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span className="hidden sm:inline">Following</span>
                {followingTotal > 0 && (
                  <span className="text-xs">({followingTotal})</span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="followers"
                className="flex items-center gap-2"
              >
                <Users className="w-4 h-4" />
                <span className="hidden sm:inline">Followers</span>
                {followersTotal > 0 && (
                  <span className="text-xs">({followersTotal})</span>
                )}
              </TabsTrigger>
            </TabsList>

            {/* Discover Tab */}
            <TabsContent value="discover" className="space-y-6">
              {/* Search Bar */}
              <div data-tour="people-search">
                <SearchBar
                  placeholder="Search by username, bio, or location..."
                  autoFocus={!initialQuery}
                  showFullResults={false}
                  onSearch={handleSearch}
                />
              </div>

              {/* Filters */}
              <div data-tour="people-filters">
                <SearchFilters
                  filters={filters}
                  onFilterChange={(key: string, value: string) =>
                    setFilters((prev) => ({ ...prev, [key]: value }))
                  }
                />
              </div>

              {/* Results */}
              <div>
                {isLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  </div>
                ) : error ? (
                  <div className="rounded-lg border border-destructive bg-destructive/10 p-6 text-center">
                    <p className="text-destructive">{error}</p>
                  </div>
                ) : results.length === 0 && currentQuery ? (
                  <div className="rounded-lg border bg-muted/50 p-12 text-center">
                    <p className="text-lg text-muted-foreground">
                      No users found for &quot;{currentQuery}&quot;
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Try a different search term or adjust your filters
                    </p>
                  </div>
                ) : results.length > 0 ? (
                  <>
                    <div className="mb-4 text-sm text-muted-foreground">
                      Found {pagination.total}+ user
                      {pagination.total !== 1 ? "s" : ""} for &quot;
                      {currentQuery}&quot;
                    </div>
                    <div className="space-y-3">
                      {results.map((result) => (
                        <UserSearchCard key={result.id} user={result} />
                      ))}
                    </div>

                    {/* Load More */}
                    {pagination.hasMore && (
                      <div className="mt-6 text-center">
                        <Button
                          onClick={handleLoadMore}
                          disabled={isLoadingMore}
                          variant="outline"
                          size="lg"
                        >
                          {isLoadingMore ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Loading...
                            </>
                          ) : (
                            "Load More"
                          )}
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-lg border bg-muted/50 p-12 text-center">
                    <Search className="mx-auto w-12 h-12 text-muted-foreground/50 mb-3" />
                    <p className="text-lg text-muted-foreground">
                      Start searching to discover people
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Try searching for usernames, interests, or locations
                    </p>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Following Tab */}
            <TabsContent value="following" className="space-y-4">
              {!user ? (
                <div className="rounded-lg border bg-muted/50 p-12 text-center">
                  <p className="text-lg text-muted-foreground">
                    Please log in to see people you follow
                  </p>
                </div>
              ) : followingQuery.isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              ) : followingQuery.isError ? (
                <div role="alert" className="space-y-2 rounded-lg border border-destructive p-4">
                  <p>Could not load people you follow.</p>
                  <Button variant="outline" onClick={() => void followingQuery.refetch()}>Retry</Button>
                </div>
              ) : following.length > 0 ? (
                <>
                  <div className="mb-4 text-sm text-muted-foreground">
                    You are following {followingTotal}{" "}
                    {followingTotal === 1 ? "person" : "people"}
                  </div>
                  <div className="space-y-2">
                    {following.map(renderUserCard)}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border bg-muted/50 p-12 text-center">
                  <UserPlus className="mx-auto w-12 h-12 text-muted-foreground/50 mb-3" />
                  <p className="text-lg text-muted-foreground">
                    You're not following anyone yet
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Start exploring and follow people to see them here
                  </p>
                  <Button
                    onClick={() => setActiveTab("discover")}
                    className="mt-4"
                    variant="outline"
                  >
                    Discover People
                  </Button>
                </div>
              )}
            </TabsContent>

            {/* Followers Tab */}
            <TabsContent value="followers" className="space-y-4">
              {user && (
                <FollowRequests
                  onChanged={refreshConnections}
                  onAvailabilityChange={setApprovalEnabled}
                />
              )}
              {!user ? (
                <div className="rounded-lg border bg-muted/50 p-12 text-center">
                  <p className="text-lg text-muted-foreground">
                    Please log in to see your followers
                  </p>
                </div>
              ) : followersQuery.isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              ) : followersQuery.isError ? (
                <div role="alert" className="space-y-2 rounded-lg border border-destructive p-4">
                  <p>Could not load your followers.</p>
                  <Button variant="outline" onClick={() => void followersQuery.refetch()}>Retry</Button>
                </div>
              ) : followers.length > 0 ? (
                <>
                  <div className="mb-4 text-sm text-muted-foreground">
                    {followersTotal}{" "}
                    {followersTotal === 1 ? "person follows" : "people follow"}{" "}
                    you
                  </div>
                  <div className="space-y-2">
                    {followers.map(renderUserCard)}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border bg-muted/50 p-12 text-center">
                  <Users className="mx-auto w-12 h-12 text-muted-foreground/50 mb-3" />
                  <p className="text-lg text-muted-foreground">
                    No followers yet
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Share your profile to get followers
                  </p>
                </div>
              )}
            </TabsContent>

          </Tabs>
        </div>
      </div>
    </PeopleOnboardingProvider>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={null}>
      <SearchPageInner />
    </Suspense>
  );
}

import { metric } from "@vercel/functions";
import { NextRequest } from "next/server";
import {
  apiError,
  apiResponse,
  authErrorResponse,
  requireAuth,
  USER_SUMMARY_SELECT,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  siteAssessmentReadsEnabled,
  siteAssessmentSelect,
} from "@/lib/site-assessment-read";
import { locationReadAccess } from "@/lib/location-read-access";
import { canViewSharedLocationContacts } from "@/lib/location-contact-access";
import { getSignedPhotoVariants } from "@/lib/storage";

function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) {
      outcome = "unauthorized";
      return noStore(authErrorResponse(auth));
    }

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      identity: `user:${auth.user.id}`,
      keyPrefix: "public-location-detail",
    });
    if (limited) {
      outcome = "limited";
      return noStore(limited);
    }

    const idText = (await params).id;
    const id = Number(idText);
    if (!/^[1-9]\d*$/.test(idText) || !Number.isSafeInteger(id) || id > 2147483647) {
      outcome = "invalid";
      return noStore(apiError("Invalid location ID", 400, "INVALID_LOCATION_ID"));
    }

    const location = await prisma.location.findUnique({
      where: { id },
      select: { createdBy: true },
    });
    const save = location && await prisma.userSave.findFirst({
      where: {
        locationId: id,
        userId: location.createdBy,
        visibility: "public",
        user: { profileVisibility: "public" },
        location: { createdBy: location.createdBy },
      },
      select: {
        caption: true,
        personalRating: true,
        tags: true,
        savedAt: true,
        user: { select: USER_SUMMARY_SELECT },
        location: {
          select: {
            id: true,
            createdBy: true,
            placeId: true,
            name: true,
            address: true,
            city: true,
            state: true,
            lat: true,
            lng: true,
            type: true,
            contactPerson: true,
            contactPhone: true,
            contacts: {
              select: {
                name: true,
                role: true,
                email: true,
                phone: true,
                notes: true,
              },
            },
            photos: {
              where: { isPrimary: true },
              take: 1,
              select: { imagekitFilePath: true },
            },
          },
        },
      },
    });
    if (!save) {
      outcome = "unavailable";
      return noStore(apiError("Public location not found", 404, "NOT_FOUND"));
    }

    const access = await locationReadAccess([save.location], auth.user);
    const assessmentReads = siteAssessmentReadsEnabled();
    const assessment = assessmentReads && access.assessmentIds.has(id)
      ? await prisma.siteAssessment.findUnique({
          where: { locationId: id },
          select: siteAssessmentSelect,
        })
      : null;
    const canSeeContacts = await canViewSharedLocationContacts(save.location.createdBy, auth.user);
    outcome = "success";
    return noStore(apiResponse({
      location: {
        id: save.location.id,
        placeId: save.location.placeId,
        name: save.location.name,
        address: save.location.address ?? null,
        city: save.location.city ?? null,
        state: save.location.state ?? null,
        lat: save.location.lat,
        lng: save.location.lng,
        type: save.location.type ?? null,
        rating: save.personalRating ?? null,
        caption: save.caption ?? null,
        tags: save.tags ?? [],
        savedAt: save.savedAt.toISOString(),
        contactPerson: canSeeContacts ? save.location.contactPerson : null,
        contactPhone: canSeeContacts ? save.location.contactPhone : null,
        contacts: canSeeContacts ? save.location.contacts : [],
        photos: save.location.photos.map((photo) => ({
          ...photo,
          sizes: getSignedPhotoVariants(photo.imagekitFilePath),
        })),
        user: save.user,
        ...(assessmentReads && { siteAssessment: assessment }),
      },
    }));
  } catch (error) {
    console.error("Error fetching public location:", error);
    return noStore(apiError("Failed to fetch public location", 500, "FETCH_ERROR"));
  } finally {
    metric("location.public_detail_reads", 1, { outcome });
    metric("location.public_detail_duration_ms", performance.now() - startedAt, { outcome });
  }
}

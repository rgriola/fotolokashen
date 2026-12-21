import { metric } from "@vercel/functions";
import { NextRequest } from "next/server";
import { apiError, apiResponse, authErrorResponse, requireAuth } from "@/lib/api-middleware";
import { locationReadAccess } from "@/lib/location-read-access";
import {
  approvedFollowerLocationAccessEnabled,
  locationPrivacyCeilingsEnabled,
} from "@/lib/location-visibility";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { siteAssessmentReadsEnabled, siteAssessmentSelect } from "@/lib/site-assessment-read";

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
      keyPrefix: "assessment-access",
    });
    if (limited) {
      outcome = "limited";
      return noStore(limited);
    }
    const idText = (await params).id;
    const id = Number(idText);
    const source = request.nextUrl.searchParams.get("source");
    const saverText = request.nextUrl.searchParams.get("saver");
    const saverId = Number(saverText);
    if (
      !/^[1-9]\d*$/.test(idText) || !Number.isSafeInteger(id) ||
      id > 2147483647 ||
      !["user", "public", "friend"].includes(source ?? "") ||
      (source !== "user" &&
        (!saverText || !/^[1-9]\d*$/.test(saverText) ||
          !Number.isSafeInteger(saverId) || saverId > 2147483647))
    ) {
      outcome = "invalid";
      return noStore(apiError("Invalid assessment access request", 400));
    }
    if (!siteAssessmentReadsEnabled()) {
      outcome = "unavailable";
      return noStore(apiError("Assessment unavailable", 404));
    }
    const newPolicy = approvedFollowerLocationAccessEnabled();
    const privacyCeilings = locationPrivacyCeilingsEnabled();
    const save = await prisma.userSave.findFirst({
      where: {
        locationId: id,
        userId: source === "user" ? auth.user.id : saverId,
        ...(source === "public" && {
          visibility: "public",
          ...(privacyCeilings && { user: { profileVisibility: "public" } }),
        }),
        ...(source === "friend" && {
          userId: { equals: saverId, not: auth.user.id },
          OR: [
            {
              visibility: "public",
              user: {
                ...(privacyCeilings && {
                  profileVisibility: { in: ["public", "followers"] },
                }),
                followers: { some: { followerId: auth.user.id } },
              },
            },
            {
              visibility: "following",
              user: newPolicy
                ? {
                    ...(privacyCeilings && {
                      profileVisibility: { in: ["public", "followers"] },
                    }),
                    followers: { some: { followerId: auth.user.id } },
                  }
                : { following: { some: { followingId: auth.user.id } } },
            },
          ],
        }),
      },
      select: {
        location: {
          select: {
            id: true,
            createdBy: true,
            contactPerson: true,
            contactPhone: true,
            entryPoint: true,
            parking: true,
            access: true,
            operatingHours: true,
            siteAssessment: { select: siteAssessmentSelect },
          },
        },
      },
    });
    if (!save) {
      outcome = "unavailable";
      return noStore(apiError("Assessment unavailable", 404));
    }
    const access = await locationReadAccess([save.location], auth.user);
    if (newPolicy) {
      const creatorIsPublic = source !== "public" || await prisma.userSave.findFirst({
        where: {
          locationId: id,
          userId: save.location.createdBy,
          visibility: "public",
          ...(privacyCeilings && {
            user: { profileVisibility: "public" },
          }),
        },
        select: { id: true },
      });
      if (!creatorIsPublic || !access.assessmentIds.has(id)) {
        outcome = "unavailable";
        return noStore(apiError("Assessment unavailable", 404));
      }
    }
    const canSeeContacts = source === "user" && access.contactIds.has(id);
    outcome = "success";
    return noStore(apiResponse({
      siteAssessment: access.assessmentIds.has(id) ? save.location.siteAssessment : null,
      ...(source === "user" && {
        contactPerson: canSeeContacts ? save.location.contactPerson : null,
        contactPhone: canSeeContacts ? save.location.contactPhone : null,
        entryPoint: save.location.entryPoint,
        parking: save.location.parking,
        access: save.location.access,
        operatingHours: save.location.operatingHours,
      }),
    }));
  } catch (error) {
    console.error("Could not verify assessment access:", error);
    return noStore(apiError("Could not verify assessment access", 500));
  } finally {
    metric("site_assessment.access_checks", 1, { outcome });
    metric("site_assessment.access_check_duration_ms", performance.now() - startedAt, { outcome });
  }
}

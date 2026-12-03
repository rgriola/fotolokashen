import { NextRequest, NextResponse } from "next/server";
import { resolveShareOpenGraphImageUrl } from "@/lib/share-links";

type RouteContext = { params: Promise<{ token: string }> };

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

function addPrivacyHeaders<T extends Response>(response: T): T {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

function genericPreview(request: NextRequest): NextResponse {
  return addPrivacyHeaders(
    NextResponse.redirect(new URL("/og-image.png", request.url), 302),
  );
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { token } = await params;
  const imageUrl = await resolveShareOpenGraphImageUrl(token);
  if (!imageUrl) return genericPreview(request);

  try {
    const image = await fetch(imageUrl, {
      cache: "no-store",
      redirect: "error",
    });
    const contentType = image.headers.get("content-type")?.split(";")[0];
    if (
      !image.ok ||
      !image.body ||
      !contentType ||
      !/^image\/(avif|jpeg|png|webp)$/.test(contentType)
    ) {
      console.error("Share preview image returned an invalid response", {
        status: image.status,
        contentType,
      });
      return addPrivacyHeaders(
        new NextResponse("Unable to load preview image", { status: 502 }),
      );
    }

    return addPrivacyHeaders(
      new Response(image.body, {
        headers: {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff",
        },
      }),
    );
  } catch (error) {
    console.error(
      "Unable to load share preview image",
      error instanceof Error ? error.name : "Unknown error",
    );
    return addPrivacyHeaders(
      new NextResponse("Unable to load preview image", { status: 502 }),
    );
  }
}

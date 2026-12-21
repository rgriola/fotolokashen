import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MapInfoWindowContent } from "./MapInfoWindowContent";
import type { MarkerData } from "./types";

const publicMarker: MarkerData = {
  id: "public-42",
  position: { lat: 40, lng: -74 },
  data: {
    placeId: "place",
    name: "City Hall",
    address: "31 Park Row",
    latitude: 40,
    longitude: -74,
    type: "Event",
  },
  isPublic: true,
  ownerUsername: "owner",
  publicLocationRaw: {
    id: 42,
    placeId: "place",
    name: "City Hall",
    address: "31 Park Row",
    city: null,
    state: null,
    lat: 40,
    lng: -74,
    type: null,
    rating: null,
    caption: null,
    tags: [],
    savedAt: null,
    photos: [
      {
        imagekitFilePath: "first",
        sizes: {
          thumbnail: "/first.jpg",
          card: "/first.jpg",
          gallery: "/first.jpg",
          full: "/first.jpg",
          og: "/first.jpg",
        },
      },
      {
        imagekitFilePath: "second",
        sizes: {
          thumbnail: "/second.jpg",
          card: "/second.jpg",
          gallery: "/second.jpg",
          full: "/second.jpg",
          og: "/second.jpg",
        },
      },
    ],
    user: {
      id: 1,
      username: "owner",
      firstName: null,
      lastName: null,
      avatar: null,
    },
  },
};

interface ElementProps {
  children?: ReactNode;
  "aria-label"?: string;
  onClick?: (event: object) => void;
}

function buttons(node: ReactNode): ReactElement<ElementProps>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<ElementProps>(child)) return [];
    return [
      ...(child.type === "button" ? [child] : []),
      ...buttons(child.props.children),
    ];
  });
}

describe("map location preview", () => {
  it("shows only the first photo, title, and separate owner link", () => {
    const markup = renderToStaticMarkup(MapInfoWindowContent({
      marker: publicMarker,
      onViewPublicDetails: vi.fn(),
      onViewSavedDetails: vi.fn(),
      onSaveLocation: vi.fn(),
      onClose: vi.fn(),
    }));

    expect(markup.indexOf('alt="City Hall"')).toBeLessThan(markup.indexOf(">City Hall</h3>"));
    expect(markup).toContain('src="/first.jpg"');
    expect(markup).not.toContain("/second.jpg");
    expect(markup).not.toContain("31 Park Row");
    expect(markup).not.toContain("Event");
    expect(markup).not.toContain("40.000");
    expect(markup).not.toContain("Get directions");
    expect(markup).toContain('href="/owner"');
    expect(markup).toContain("text-foreground underline");
    expect(markup).not.toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<a\b/);
  });

  it("opens public details from the preview without forwarding a click event", () => {
    const onViewPublicDetails = vi.fn();
    const onViewSavedDetails = vi.fn();
    const content = MapInfoWindowContent({
      marker: publicMarker,
      onViewPublicDetails,
      onViewSavedDetails,
      onSaveLocation: vi.fn(),
      onClose: vi.fn(),
    });
    const controls = buttons(content);
    const preview = controls.find(
      (control) => control.props["aria-label"] === "View details for City Hall",
    );

    expect(preview).toBeDefined();
    preview?.props.onClick?.({ type: "click" });
    expect(onViewPublicDetails).toHaveBeenCalledOnce();
    expect(onViewPublicDetails).toHaveBeenCalledWith();
    expect(onViewSavedDetails).not.toHaveBeenCalled();
  });

  it("does not offer details for an unsaved temporary marker", () => {
    const content = MapInfoWindowContent({
      marker: { ...publicMarker, isPublic: false, publicLocationRaw: undefined, isTemporary: true },
      onViewPublicDetails: vi.fn(),
      onViewSavedDetails: vi.fn(),
      onSaveLocation: vi.fn(),
      onClose: vi.fn(),
    });
    expect(buttons(content).some(
      (control) => control.props["aria-label"]?.startsWith("View details"),
    )).toBe(false);
    expect(renderToStaticMarkup(content)).toContain("31 Park Row");
  });

  it("keeps the saved-location details action working", () => {
    const onViewSavedDetails = vi.fn();
    const content = MapInfoWindowContent({
      marker: {
        ...publicMarker,
        isPublic: false,
        publicLocationRaw: undefined,
        userSave: {
          id: 1,
          userId: 1,
          locationId: 42,
          savedAt: new Date(),
          caption: null,
          tags: null,
          isFavorite: false,
          personalRating: null,
          visitedAt: null,
          color: null,
          visibility: "private",
        },
      },
      onViewPublicDetails: vi.fn(),
      onViewSavedDetails,
      onSaveLocation: vi.fn(),
      onClose: vi.fn(),
      ownerUsername: "saved-owner",
    });
    const preview = buttons(content).find(
      (control) => control.props["aria-label"] === "View details for City Hall",
    );
    expect(preview).toBeDefined();
    preview?.props.onClick?.({ type: "click" });
    expect(onViewSavedDetails).toHaveBeenCalledOnce();
    expect(onViewSavedDetails).toHaveBeenCalledWith();
    expect(renderToStaticMarkup(content)).toContain('href="/saved-owner"');
  });
});

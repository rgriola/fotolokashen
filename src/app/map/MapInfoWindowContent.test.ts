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
  },
  isPublic: true,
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
    photos: [],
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
  it("opens public details from the address and photo without forwarding a click event", () => {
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
    const address = controls.find(
      (control) => control.props["aria-label"] === "View location details for 31 Park Row",
    );
    const photo = controls.find(
      (control) => control.props["aria-label"] === "View details for City Hall",
    );

    expect(address).toBeDefined();
    expect(photo).toBeDefined();
    address?.props.onClick?.({ type: "click" });
    photo?.props.onClick?.({ type: "click" });
    expect(onViewPublicDetails).toHaveBeenCalledTimes(2);
    expect(onViewPublicDetails).toHaveBeenNthCalledWith(1);
    expect(onViewPublicDetails).toHaveBeenNthCalledWith(2);
    expect(onViewSavedDetails).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(content)).toContain("underline");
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
      (control) => control.props["aria-label"]?.startsWith("View location details"),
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
    });
    const address = buttons(content).find(
      (control) => control.props["aria-label"] === "View location details for 31 Park Row",
    );
    expect(address).toBeDefined();
    address?.props.onClick?.({ type: "click" });
    expect(onViewSavedDetails).toHaveBeenCalledOnce();
    expect(onViewSavedDetails).toHaveBeenCalledWith();
  });
});

import type { Step } from "react-joyride";

export const locationsSteps: Step[] = [
  {
    target: '[data-tour="locations-search"]',
    content:
      "Search your saved locations by name, address, city, state, or even your custom tags.",
    skipBeacon: true,
    placement: "bottom",
  },
  {
    target: '[data-tour="location-source-toggles"]',
    content:
      "Toggle to view public locations from the community or locations shared by friends you follow.",
    placement: "bottom",
  },
  {
    target: '[data-tour="locations-view-toggle"]',
    content:
      "Switch between grid view (with photos) and compact list view for different browsing experiences.",
    placement: "bottom",
  },
  {
    target: '[data-tour="locations-filter"]',
    content:
      "Click here to filter your locations by type, show only favorites, or change the sort order.",
    placement: "bottom-start",
  },
  {
    target: '[data-tour="location-card"]',
    content:
      "Click any location card to view full details, photos, and all your notes.",
    placement: "right",
    isFixed: true,
    // Shift the SVG cutout down while preserving its original dimensions.
    spotlightPadding: { top: -55, bottom: 75, left: 10, right: 10 },
  },
  {
    target: '[data-tour="location-share"]',
    content:
      "Share your favorite locations with friends via a link, or directly to other Fotolokashen users.",
    placement: "right",
    isFixed: true,
    spotlightPadding: { top: -55, bottom: 75, left: 10, right: 10 },
  },
];

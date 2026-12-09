import {
  isValidElement,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { describe, expect, it, vi } from "vitest";

const updateCaption = vi.hoisted(() => vi.fn());

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => [initial, vi.fn()],
    useRef: (initial: unknown) => ({ current: initial }),
    useCallback: (callback: unknown) => callback,
    useEffect: vi.fn(),
  };
});
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/hooks/usePhotoCacheManager", () => ({
  usePhotoCacheManager: () => ({
    cachedPhotos: [
      {
        id: "cached-1",
        originalFilename: "photo.jpg",
        preview: "blob:photo",
        fileSize: 1,
        caption: "Original",
      },
    ],
    updateCaption,
    isUploading: false,
  }),
}));

import { ImageKitUploader } from "./ImageKitUploader";

function findCaptionInput(
  node: ReactNode,
): ReactElement<InputHTMLAttributes<HTMLInputElement>> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const input = findCaptionInput(child);
      if (input) return input;
    }
  }
  if (isValidElement<InputHTMLAttributes<HTMLInputElement>>(node)) {
    if (
      node.type === "input" &&
      node.props["aria-label"] === "Caption for photo.jpg"
    ) {
      return node;
    }
    return findCaptionInput(node.props.children);
  }
}

describe("deferred photo upload captions", () => {
  it("writes caption input to the photo cache used by location creation", () => {
    const tree = ImageKitUploader({ uploadMode: "deferred" });
    const input = findCaptionInput(tree);
    expect(input?.props.value).toBe("Original");
    input?.props.onChange?.({
      target: { value: "New caption" },
    } as React.ChangeEvent<HTMLInputElement>);
    expect(updateCaption).toHaveBeenCalledWith("cached-1", "New caption");
  });
});

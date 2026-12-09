import {
  isValidElement,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => [initial, vi.fn()],
    useEffect: vi.fn(),
  };
});

import { PhotoCarouselManager } from "./PhotoCarouselManager";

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
      node.props["aria-label"]?.startsWith("Caption for")
    ) {
      return node;
    }
    return findCaptionInput(node.props.children);
  }
}

describe("photo carousel captions", () => {
  it("forwards edits, including clearing a caption, to the selected photo", () => {
    const onCaptionChange = vi.fn();
    const tree = PhotoCarouselManager({
      photos: [
        {
          id: 1,
          imagekitFileId: "file-1",
          imagekitFilePath: "/photo.jpg",
          originalFilename: "photo.jpg",
          fileSize: 1,
          mimeType: "image/jpeg",
          url: "/photo.jpg",
          caption: "Original",
        },
      ],
      onCaptionChange,
      onSetPrimary: vi.fn(),
      onRemovePhoto: vi.fn(),
    });
    const input = findCaptionInput(tree);
    expect(input?.props.value).toBe("Original");
    input?.props.onChange?.({
      target: { value: "Updated" },
    } as React.ChangeEvent<HTMLInputElement>);
    input?.props.onChange?.({
      target: { value: "" },
    } as React.ChangeEvent<HTMLInputElement>);
    expect(onCaptionChange.mock.calls).toEqual([
      [0, "Updated"],
      [0, ""],
    ]);
  });
});

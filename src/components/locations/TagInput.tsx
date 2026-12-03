"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tag, X } from "lucide-react";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";

interface TagInputProps {
  tags: string[];
  onTagsChange: (tags: string[]) => void;
}

const TAG_REGEX = /^[a-zA-Z0-9\s\-]+$/;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 25;

export function TagInput({ tags, onTagsChange }: TagInputProps) {
  const [tagInput, setTagInput] = useState("");

  const handleAddTag = () => {
    const trimmedTag = tagInput.trim();

    if (!trimmedTag) return;

    if (tags.includes(trimmedTag)) {
      toast.error(TOAST.TAGS.DUPLICATE);
      return;
    }

    if (tags.length >= MAX_TAGS) {
      toast.error(TOAST.TAGS.MAX_REACHED);
      return;
    }

    if (trimmedTag.length > MAX_TAG_LENGTH) {
      toast.error(TOAST.TAGS.TOO_LONG);
      return;
    }

    if (!TAG_REGEX.test(trimmedTag)) {
      toast.error(TOAST.TAGS.INVALID_CHARS);
      return;
    }

    onTagsChange([...tags, trimmedTag]);
    setTagInput("");
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onTagsChange(tags.filter((tag) => tag !== tagToRemove));
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <Label htmlFor="tags">Tags</Label>
        <span className="text-xs text-muted-foreground">
          {tags.length}/{MAX_TAGS} • each tag {MAX_TAG_LENGTH} chars max
        </span>
      </div>
      <div className="relative">
        <Input
          id="tags"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAddTag();
            }
          }}
          placeholder="Add tags..."
          maxLength={MAX_TAG_LENGTH}
          className="pr-10"
        />
        <Button
          type="button"
          onClick={handleAddTag}
          variant="ghost"
          size="icon"
          className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
        >
          <Tag className="w-4 h-4" />
        </Button>
      </div>

      {/* Current Tags */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {tags.map((tag) => (
            <Badge key={tag} variant="secondary" className="gap-1">
              {tag}
              <button
                type="button"
                onClick={() => handleRemoveTag(tag)}
                className="ml-1 hover:text-destructive"
              >
                <X className="w-3 h-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

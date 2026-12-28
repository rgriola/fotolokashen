"use client";

import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { DayPicker } from "react-day-picker";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface Props {
  value: string;
  onChange: (value: string) => void;
}

export function productionDateValue(date: Date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function ProductionDatePicker({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const selected = value ? new Date(`${value}T12:00:00`) : undefined;
  const validDate =
    selected && !Number.isNaN(selected.getTime()) ? selected : undefined;
  const [month, setMonth] = useState(() => validDate || new Date());
  const currentYear = new Date().getFullYear();
  const startYear = Math.min(1900, validDate?.getFullYear() ?? currentYear);
  const endYear = Math.max(
    currentYear + 100,
    validDate?.getFullYear() ?? currentYear,
  );

  function changeOpen(nextOpen: boolean) {
    if (nextOpen) setMonth(validDate || new Date());
    setOpen(nextOpen);
  }

  function selectDate(date: Date | undefined) {
    if (!date) return;
    onChange(productionDateValue(date));
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          id="productionDate"
          type="button"
          variant="outline"
          className="w-full justify-start font-normal"
        >
          <CalendarDays aria-hidden="true" />
          <span className="truncate">
            {validDate
              ? new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }).format(validDate)
              : value || "Select date"}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
        style={{ maxHeight: "var(--radix-popover-content-available-height)" }}
        aria-label="Choose production date"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const day = contentRef.current?.querySelector<HTMLButtonElement>(
            '[role="grid"] button[tabindex="0"]',
          );
          (day ?? contentRef.current)?.focus({ preventScroll: true });
        }}
      >
        <DayPicker
          mode="single"
          selected={validDate}
          onSelect={selectDate}
          month={month}
          onMonthChange={setMonth}
          startMonth={new Date(startYear, 0)}
          endMonth={new Date(endYear, 11)}
          captionLayout="dropdown-years"
          navLayout="after"
          autoFocus
          classNames={{
            root: "relative",
            month: "w-full",
            month_caption: "flex h-10 items-center pr-20",
            dropdowns: "flex items-center gap-2",
            dropdown_root: "relative",
            dropdown: "peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0",
            caption_label: "pointer-events-none flex items-center rounded-md border px-2 py-1 text-sm peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
            nav: "absolute right-0 top-0 flex",
            button_previous: "flex size-10 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-ring",
            button_next: "flex size-10 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-ring",
            chevron: "size-4 fill-current",
            month_grid: "w-full table-fixed border-collapse",
            weekday: "h-10 text-center text-xs font-normal text-muted-foreground",
            day: "p-0 text-center [&[data-selected=true]>button]:bg-primary [&[data-selected=true]>button]:text-primary-foreground",
            day_button: "mx-auto flex h-10 w-full max-w-10 items-center justify-center rounded-md text-sm hover:bg-accent focus-visible:outline-ring",
            today: "font-semibold",
          }}
        />
        {value && (
          <Button
            type="button"
            variant="ghost"
            className="mt-2 w-full"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
          >
            Clear date
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

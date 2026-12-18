"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  menuAlign?: "left" | "right";
}

export function CustomSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "-- Pilih --",
  disabled = false,
  ariaLabel,
  className = "w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white",
  menuAlign = "left",
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`flex items-center justify-between gap-2 text-left transition focus:border-orange-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <span className="truncate">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
            open ? "rotate-180 text-orange-400" : ""
          }`}
        />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className={`absolute top-full z-[1200] mt-1.5 max-h-60 min-w-full w-max max-w-[85vw] overflow-y-auto rounded-xl border border-zinc-700 bg-obsidian-950 p-1 shadow-2xl ${
            menuAlign === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={`${opt.value}-${opt.label}`}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? "bg-orange-500/20 text-orange-300"
                    : "text-zinc-200 hover:bg-obsidian-800 hover:text-white"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-orange-400" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

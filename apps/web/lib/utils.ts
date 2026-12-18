import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names, letting later Tailwind classes win (used by the Agents UI components). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

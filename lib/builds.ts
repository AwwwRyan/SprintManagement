/**
 * Builds page (test builds per App Type, Staging / Demo): form checks. Builds are links, not
 * files (they're ~200 MB and the Spark plan has no file storage). Pure, no Firebase imports.
 */
import { z } from "zod";
import { BUILD_ENVIRONMENTS } from "@/lib/constants";

/** Limits the Firestore rules enforce too. */
export const BUILD_LIMITS = { version: 60, url: 2000, notes: 4000, tasks: 200 } as const;

/** Trims, and adds https:// when someone pastes "onedrive.live.com/…". */
export function normalizeBuildUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

export function isBuildUrl(url: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(url)) return false;
  try {
    return !!new URL(url).hostname.includes(".") || new URL(url).hostname === "localhost";
  } catch {
    return false;
  }
}

export const buildFormSchema = z.object({
  appTypeId: z.string().min(1, "Choose the app"),
  environment: z.enum(BUILD_ENVIRONMENTS, { message: "Choose Staging or Demo" }),
  version: z.string().trim().min(1, "Enter the version, e.g. 2.4.1 (182)").max(BUILD_LIMITS.version, "Keep the version short"),
  url: z
    .string()
    .transform(normalizeBuildUrl)
    .refine((u) => u.length > 0, "Paste the Teams link")
    .refine((u) => u.length <= BUILD_LIMITS.url, "That link is too long")
    .refine(isBuildUrl, "That doesn't look like a web link (https://…)"),
  sprintId: z.string().nullable(),
  notes: z.string().trim().max(BUILD_LIMITS.notes, "Notes are too long"),
  taskIds: z.array(z.string()).max(BUILD_LIMITS.tasks, `Pick at most ${BUILD_LIMITS.tasks} tasks`),
});

export type BuildForm = z.input<typeof buildFormSchema>;
export type BuildFormValues = z.output<typeof buildFormSchema>;

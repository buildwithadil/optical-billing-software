import { z } from "zod";

export const paperFormatSchema = z.enum(["5X7", "A4", "THERMAL80"]);
export type PaperFormat = z.infer<typeof paperFormatSchema>;

export function paperFormatFromSnapshot(snapshot: { paper_format?: unknown; paper_size?: unknown }): PaperFormat {
  const format = paperFormatSchema.safeParse(snapshot.paper_format);
  if (format.success) return format.data;

  if (snapshot.paper_size === "A4" || snapshot.paper_size === "THERMAL80") return snapshot.paper_size;
  return "5X7";
}

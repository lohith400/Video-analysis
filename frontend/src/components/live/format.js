// Re-exports so live components import formatting from one place.
export { evidenceUrl } from "../../lib/live";
import { formatPlate } from "../../lib/data";

export function formatPlateSafe(plate) {
  return formatPlate(plate) || "—";
}

import type { FieldGuide } from "../../packages/shared/src/field-guide.ts";
import type { HabitatCatalog } from "../../packages/shared/src/types/habitats.ts";

export function habitatProblems(
  catalog: HabitatCatalog,
  guide: Pick<FieldGuide, "entries">,
): { at: string; message: string }[];

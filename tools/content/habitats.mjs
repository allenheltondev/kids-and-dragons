/**
 * What the schema cannot see in content/habitats.json (#813): every id is a
 * Field Guide page of the right kind with a picture to put on a card, no
 * creature is listed twice, and `alsoHomes` never repeats `home`.
 * tools/content/habitats.test.ts holds the places themselves to canon.
 */

/**
 * @param {import("../../packages/shared/src/types/habitats.ts").HabitatCatalog} catalog
 * @param {{ entries: Record<string, { category: string, art?: string }> }} guide
 * @returns {{ at: string, message: string }[]}
 */
export function habitatProblems(catalog, guide) {
  const problems = [];
  const seen = new Set();
  const check = (at, id, category, needsArt) => {
    const entry = guide.entries[id];
    if (!entry || entry.category !== category) {
      problems.push({ at, message: `${id} is not a Field Guide ${category === "places" ? "place" : "creature"}` });
    } else if (needsArt && !entry.art) {
      problems.push({ at, message: `${id} has no picture, so it cannot be a card` });
    }
  };
  catalog.habitats.forEach((habitat, i) => {
    const at = `/habitats/${i}`;
    if (seen.has(habitat.creature)) problems.push({ at: `${at}/creature`, message: `${habitat.creature} is listed twice` });
    seen.add(habitat.creature);
    check(`${at}/creature`, habitat.creature, "creatures", true);
    check(`${at}/home`, habitat.home, "places", true);
    habitat.alsoHomes.forEach((id, j) => check(`${at}/alsoHomes/${j}`, id, "places", false));
    if (habitat.alsoHomes.includes(habitat.home)) problems.push({ at: `${at}/alsoHomes`, message: `repeats the home ${habitat.home}` });
  });
  return problems;
}

// Load the bundled seed assets from disk (Node scripts only).
import { readFileSync } from "fs";
import { resolve } from "path";
import { TRANSLATED_LOCALES } from "../../src/i18n/locales";
import type { ExerciseSeedFile, ExerciseTextPack } from "../../src/services/SeedService";

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(resolve("assets/seed", name), "utf-8")) as T;

export function loadSeedAssets(): { base: ExerciseSeedFile; packs: ExerciseTextPack[] } {
  return {
    base: read<ExerciseSeedFile>("exercises.seed.json"),
    packs: TRANSLATED_LOCALES.map(l => read<ExerciseTextPack>(`exercises.text.${l}.json`)),
  };
}

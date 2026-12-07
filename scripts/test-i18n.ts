#!/usr/bin/env tsx
// ============================================================================
// Multi-language checks — run against the REAL bundled catalog.
//   npm run test-i18n      (run npm run build-seed first if data changed)
// ============================================================================

import { existsSync, readFileSync } from "fs";
import { SqlJsAdapter } from "../src/db/connection";
import { createDataLayer, type DataLayer } from "../src/index";
import { normalizeText, buildSearchKey } from "../src/i18n/normalize";
import { formatNumber, formatInt, parseDecimal, sanitizeDecimalInput, sanitizeIntegerInput } from "../src/i18n/format";
import { translate } from "../src/i18n/translate";
import { resolveDeviceLocale, resolveLocale, LOCALES } from "../src/i18n/locales";
import { matchMuscleIds } from "../src/i18n/taxonomyNames";
import { slugify, MUSCLE_TO_GROUP } from "../src/domain/taxonomy";
import { en } from "../src/i18n/strings/en";
import { es419 } from "../src/i18n/strings/es-419";
import { ptBR } from "../src/i18n/strings/pt-BR";
import { checkTranslations, srcHash, type TranslationFile } from "./lib/catalogI18n";
import { loadSeedAssets } from "./lib/seedAssets";
import type { ExerciseSeedFile, ExerciseTextPack } from "../src/services/SeedService";

let passed = 0, failed = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✅" : "❌"} ${label}${ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
  ok ? passed++ : failed++;
}
const ok = (label: string, cond: boolean, detail = "") => check(label + (cond || !detail ? "" : ` (${detail})`), cond, true);

const NNBSP = " ";

async function freshDl(): Promise<DataLayer> {
  const db = await SqlJsAdapter.open(null);
  return createDataLayer(db);
}

async function main() {
  // ── 1. Pure helpers ─────────────────────────────────────────────
  console.log("1. NORMALIZATION & FORMATTING");
  check("accents/case/punctuation fold", normalizeText("  Subida al CAJÓN — Step-Up! "), "subida al cajon step up");
  check("ñ / ç fold", [normalizeText("Pequeño"), normalizeText("Elevação")], ["pequeno", "elevacao"]);
  check("search key with aliases", buildSearchKey("Jalón al pecho", ["polea al pecho", "Jalón al pecho"]),
    "|jalon al pecho|polea al pecho|");
  check("formatNumber thin-space thousands", formatNumber(12345.5), `12${NNBSP}345.5`);
  check("formatNumber drops trailing zeros", [formatNumber(72.5), formatNumber(80), formatNumber(72.25, 1)], ["72.5", "80", "72.3"]);
  check("formatInt", [formatInt(1234567.4), formatInt(999)], [`1${NNBSP}234${NNBSP}567`, "999"]);
  check("comma → period while typing", sanitizeDecimalInput("72,5"), "72.5");
  check("one period only", sanitizeDecimalInput("1.2.3"), "1.23");
  check("negative only when allowed", [sanitizeDecimalInput("-5", true), sanitizeDecimalInput("-5")], ["-5", "5"]);
  check("integer input digits only", sanitizeIntegerInput("1,2a3"), "123");
  check("parseDecimal accepts comma", [parseDecimal("72,5"), parseDecimal("72.5"), parseDecimal("-7,5")], [72.5, 72.5, -7.5]);
  ok("parseDecimal rejects junk", Number.isNaN(parseDecimal("")) && Number.isNaN(parseDecimal(".")));
  check("slugify folds accents", [slugify("Subida al cajón"), slugify("Elevação pélvica")], ["subida-al-cajon", "elevacao-pelvica"]);

  // ── 2. Locales & dictionaries ───────────────────────────────────
  console.log("\n2. LOCALES & DICTIONARIES");
  check("device locale mapping",
    ["es-CO", "es-MX", "es-ES", "pt-BR", "pt-PT", "en-GB", "nl-NL", null].map(resolveDeviceLocale),
    ["es-419", "es-419", "es-419", "pt-BR", "pt-BR", "en", "en", "en"]);
  check("explicit preference wins", resolveLocale("pt-BR", "es-CO"), "pt-BR");
  const keys = (d: Record<string, string>) => Object.keys(d).sort();
  check("es-419 has exactly the English keys", keys(es419), keys(en));
  check("pt-BR has exactly the English keys", keys(ptBR), keys(en));
  const ph = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort().join(",");
  const badPh = Object.keys(en).filter(k =>
    ph((en as Record<string, string>)[k]) !== ph((es419 as Record<string, string>)[k]) ||
    ph((en as Record<string, string>)[k]) !== ph((ptBR as Record<string, string>)[k]));
  check("placeholders identical in every language", badPh, []);
  const untranslated = Object.keys(en).filter(k =>
    (en as Record<string, string>)[k] === (es419 as Record<string, string>)[k] &&
    (en as Record<string, string>)[k] === (ptBR as Record<string, string>)[k] &&
    /[a-z]{4,}/i.test((en as Record<string, string>)[k]));
  console.log(`   ℹ️  identical in all three (loanwords/units): ${untranslated.join(", ")}`);
  check("plural one/other", [
    translate("en", "count.exercises", { count: 1 }), translate("es-419", "count.exercises", { count: 3 }),
    translate("pt-BR", "count.exercises", { count: 0 }),
  ], ["1 exercise", "3 ejercicios", "0 exercícios"]);
  check("interpolation", translate("es-419", "home.welcomeName", { name: "Alex" }), "¡Hola, Alex!");

  // ── 3. Real catalog in three languages ──────────────────────────
  console.log("\n3. CATALOG (real seed)");
  const assets = loadSeedAssets();
  const dl = await freshDl();
  const r = await dl.seedService.seedCatalogIfNeeded(assets.base, assets.packs);
  check("seeded all exercises", r.exercises, assets.base.count);
  check("seeded translations for both languages", r.translations, assets.base.count * 2);
  check("same version → no-op", (await dl.seedService.seedCatalogIfNeeded(assets.base, assets.packs)).seeded, false);

  const memes = ["doomscrolling", "cheese-sandwich", "shoveling-snow", "it-s-all-you-bro",
    "mop-up-chalk", "quark-in-the-locker-room", "re-rack-the-weights"];
  check("no meme exercises in the catalog", (await dl.exercises.getByIds(memes)).length, 0);
  const assetText = ["exercises.seed.json", "exercises.text.es-419.json", "exercises.text.pt-BR.json"]
    .map(f => readFileSync(`assets/seed/${f}`, "utf-8")).join("");
  check("no meme ids anywhere in the bundled assets", memes.filter(m => assetText.includes(`"${m}"`)), []);

  const names = async (id: string) => {
    const out: string[] = [];
    for (const l of LOCALES) { dl.setLocale(l); out.push((await dl.exercises.getById(id))!.name); }
    dl.setLocale("en");
    return out;
  };
  check("bench-press in en / es / pt", await names("bench-press"), ["Bench Press", "Press de banca", "Supino reto"]);
  check("fixed es duplicate", await names("step-up"), ["Step-Up", "Subida al escalón", "Step-up"]);
  check("fixed pt name", (await names("one-arm-dumbbell-press"))[2], "Desenvolvimento unilateral com halter");
  dl.setLocale("es-419");
  const bp = (await dl.exercises.getById("bench-press"))!;
  ok("es instructions are Spanish", /barra|banco/i.test(bp.instructions) && !/\bthe\b/i.test(bp.instructions));
  dl.setLocale("en");

  // ── 4. Search ───────────────────────────────────────────────────
  console.log("\n4. SEARCH");
  const ids = async (q: string, extra = {}) => (await dl.exercises.search({ query: q, sort: "name", ...extra })).map(e => e.id);

  dl.setLocale("es-419");
  ok("es: 'cajon' (no accent) finds Subida al cajón", (await ids("cajon")).includes("box-step-up"));
  ok("es: 'CAJÓN' (caps) finds it too", (await ids("CAJÓN")).includes("box-step-up"));
  const enInEs = await dl.exercises.search({ query: "bench press" });
  ok("es: English query still works", enInEs.some(e => e.id === "bench-press"));
  check("es: …and returns the Spanish name", enInEs.find(e => e.id === "bench-press")?.name, "Press de banca");
  const espalda = await dl.exercises.search({ query: "espalda", sort: "name" });
  const backMuscles = new Set(["lats", "trapezius", "lower-back"]);
  ok("es: 'espalda' (muscle group) returns back exercises", espalda.length > 30, `${espalda.length}`);
  ok("es: every 'espalda' hit trains a back muscle or says espalda",
    espalda.every(e => [...e.primaryMuscles, ...e.secondaryMuscles].some(m => backMuscles.has(m))
      || normalizeText(e.name).includes("espalda")));
  const pressPecho = await dl.exercises.search({ query: "press pecho", sort: "name" });
  ok("es: multi-word 'press pecho' = presses that train the chest",
    pressPecho.length > 5 && pressPecho.every(e => /press/i.test(e.name) || /press/i.test(e.id)),
    `${pressPecho.length}`);
  ok("es: 'press pecho' includes Press de banca", pressPecho.some(e => e.id === "bench-press"));
  const remo = await dl.exercises.search({ query: "remo" });
  ok("es: current-language name matches rank first", normalizeText(remo[0]?.name).includes("remo"), remo[0]?.name);
  // ("supino" is also Spanish — "agarre supino" — so use a Portuguese-only word)
  check("es: Portuguese is NOT searched (current + English only)", await ids("agachamento"), []);
  dl.setLocale("pt-BR");
  ok("pt: 'supino' finds Supino reto", (await ids("supino")).includes("bench-press"));
  ok("pt: 'panturrilha' (muscle) finds calf raises", (await ids("panturrilha")).includes("standing-calf-raise"));
  check("pt: Spanish is NOT searched", (await ids("sentadilla")).length, 0);
  dl.setLocale("en");
  ok("en: 'step up' matches 'Step-Up' (punctuation-insensitive)", (await ids("step up")).includes("step-up"));
  check("en: Spanish not searched in English mode", (await ids("sentadilla")).length, 0);
  check("hidden exercises never in search", (await ids("deprecated")).length, 0);
  check("muscle matcher: 'espalda' → back muscles", matchMuscleIds("espalda", "es-419").sort(), ["lats", "lower-back", "trapezius"]);
  ok("muscle matcher: English fallback 'back' in es mode", matchMuscleIds("back", "es-419").includes("lats"));
  ok("muscle matcher: groups map via taxonomy", matchMuscleIds("hombros", "es-419").every(m => MUSCLE_TO_GROUP[m] === "shoulders"));

  // ── 5. Name matching for imports ────────────────────────────────
  console.log("\n5. NAME MATCHING (imports)");
  const byName = async (n: string) => (await dl.exercises.getByName(n))?.id ?? null;
  check("English", await byName("Bench Press"), "bench-press");
  check("Spanish", await byName("Press de banca"), "bench-press");
  check("Portuguese", await byName("supino reto"), "bench-press");
  check("Spanish without accent, odd case", await byName("SUBIDA AL CAJON"), "box-step-up");
  check("hidden still resolvable by name", await byName("Running (Deprecated, not in use)"), "running-deprecated-not-in-use");
  check("unknown → null", await byName("Definitely Not An Exercise"), null);

  const csv = [
    "workout,start,end,exercise,weight,bodyweight,extraWeight,assistingWeight,distanceKM,distanceM,reps,calories,time,warmup,max,fail,checked,setComment,workoutComment,form,sleep,calories,stress",
    `"Día de pecho",1748779200000,1748782800000,Press de banca,60,,,,,,10,,,false,false,false,1748779500000,,,,,,`,
    `"Día de pecho",1748779200000,1748782800000,Mi ejercicio raro,10,,,,,,10,,,false,false,false,1748779600000,,,,,,`,
  ].join("\n");
  dl.setLocale("es-419");
  const rep = await dl.strengthLogImport.importCsv(csv);
  check("StrengthLog CSV with Spanish names: catalog match", rep.exercisesMatched, 1);
  check("…and the unknown one is created", rep.exercisesCreated, ["Mi ejercicio raro"]);
  const created = (await dl.exercises.search({ query: "mi ejercicio raro" }))[0];
  check("created exercise notes in the app language", created?.notes, translate("es-419", "import.slNotes"));
  check("user exercise reads the same in every language", (dl.setLocale("pt-BR"), (await dl.exercises.getById(created.id))!.name), "Mi ejercicio raro");

  // ── 6. Writes never leak translations into canonical columns ─────
  console.log("\n6. CANONICAL TEXT");
  dl.setLocale("es-419");
  await dl.exercises.update("bench-press", { isAssisted: true });
  await dl.exercises.update("bench-press", { isAssisted: false });
  check("toggling a flag in Spanish keeps English canonical", (await dl.exercises.getById("bench-press", { locale: "en" }))!.name, "Bench Press");
  check("…while Spanish still reads Spanish", (await dl.exercises.getById("bench-press"))!.name, "Press de banca");

  const w = await dl.workoutService.startEmpty("Test");
  const gid = await dl.workouts.addGroup(w.id, { id: "", groupType: "standard", order: 1, config: {}, entries: [] });
  const eid = await dl.workouts.addEntry(gid, "bench-press");
  const sid = await dl.workouts.addSet(eid, { setType: "working", weight: 72.5, weightUnit: "kg", loadModifier: "total",
    reps: 8, durationSeconds: null, targetReps: null, rpe: null, rir: null, restSeconds: 90, completed: false });
  await dl.workouts.completeSet(sid);
  await dl.workouts.finish(w.id);
  const envelope = await dl.exportService.exportWorkoutsByIds([w.id]);
  const embedded = (envelope.data as { exercises?: { id: string; name: string }[] }).exercises?.find(e => e.id === "bench-press");
  check("shared envelope is language-neutral (English)", embedded?.name, "Bench Press");
  check("summary names follow the language (es)", (await dl.workouts.getSummaries(5))[0].exerciseNames, ["Press de banca"]);
  dl.setLocale("pt-BR");
  check("…(pt)", (await dl.workouts.getSummaries(5))[0].exerciseNames, ["Supino reto"]);
  const bpPrimary = (await dl.exercises.getById("bench-press"))!.primaryMuscles;
  check("summary muscles localized (pt)", [...(await dl.workouts.getSummaries(5))[0].primaryMuscleNames].sort(),
    bpPrimary.map(m => translate("pt-BR", `muscle.${m}` as never)).sort());
  const sim = await dl.similarity.getSimilar("bench-press", { limit: 3 });
  ok("similar exercise names localized", sim.length === 3 && sim.every(s => /supino|crucifixo|flex|press/i.test(s.name)),
    sim.map(s => s.name).join(", "));
  check("muscle repository localized", (await dl.muscles.getById("hamstrings"))?.name, "Posteriores de coxa");
  const csvRows = await dl.exportService.toCsvRows();
  check("CSV keeps the stable id and the readable name", [csvRows[0]?.exerciseId, csvRows[0]?.exerciseName, csvRows[0]?.weight], ["bench-press", "Supino reto", 72.5]);
  dl.setLocale("en");

  // ── 7. Catalog upgrade path ────────────────────────────────────
  console.log("\n7. CATALOG UPGRADE");
  {
    const up = await freshDl();
    const ex = (id: string, name: string) => ({
      id, name, type: "strength" as const, equipment: "barbells" as const, instructions: "Step.", notes: "Note.",
      primaryMuscles: ["chest"], secondaryMuscles: [], similar: [] as [string, number][],
    });
    const v1: ExerciseSeedFile = { version: 2, catalogVersion: "v1", generatedAt: "", count: 3,
      exercises: [ex("keep-me", "Keep Me"), ex("used-gone", "Used Gone"), ex("unused-gone", "Unused Gone")] };
    const p1: ExerciseTextPack = { version: 2, locale: "es-419", catalogVersion: "v1",
      texts: { "keep-me": { name: "Consérvame", instructions: "Paso.", notes: "Nota." } } };
    await up.seedService.seedCatalogIfNeeded(v1, [p1]);
    const uw = await up.workoutService.startEmpty("W");
    const ug = await up.workouts.addGroup(uw.id, { id: "", groupType: "standard", order: 1, config: {}, entries: [] });
    await up.workouts.addEntry(ug, "used-gone");
    const mine = await up.exercises.create({ name: "Mine", type: "strength", equipment: "other", instructions: "", notes: "",
      primaryMuscles: [], secondaryMuscles: [], media: { images: [], videoUrl: null }, isUserCreated: true, isAssisted: false });

    const v2: ExerciseSeedFile = { ...v1, catalogVersion: "v2", count: 1,
      exercises: [{ ...ex("keep-me", "Keep Me Renamed"), aliases: ["kmr"] }] };
    const p2: ExerciseTextPack = { ...p1, catalogVersion: "v2",
      texts: { "keep-me": { name: "Consérvame (nuevo)", instructions: "Paso.", notes: "Nota.", aliases: ["consérvalo"] } } };
    const res = await up.seedService.seedCatalogIfNeeded(v2, [p2]);
    check("upgrade ran", [res.seeded, res.removed, res.hidden], [true, 1, 1]);
    check("unused removed exercise deleted", await up.exercises.getById("unused-gone"), null);
    check("used removed exercise hidden, not deleted", (await up.exercises.getById("used-gone"))?.isHidden, true);
    check("updated English text", (await up.exercises.getById("keep-me"))?.name, "Keep Me Renamed");
    up.setLocale("es-419");
    check("updated translation", (await up.exercises.getById("keep-me"))?.name, "Consérvame (nuevo)");
    check("translated alias is searchable", (await up.exercises.search({ query: "conservalo" })).map(e => e.id), ["keep-me"]);
    up.setLocale("en");
    check("English alias is searchable", (await up.exercises.search({ query: "kmr" })).map(e => e.id), ["keep-me"]);
    check("user exercise untouched", (await up.exercises.getById(mine.id))?.name, "Mine");
    check("version stored", await up.seedService.getCatalogVersion(), "v2");
    let threw = false;
    try { await up.seedService.seedCatalog({ ...v2, catalogVersion: "v3" }, [p2]); } catch { threw = true; }
    check("mismatched text pack is rejected", threw, true);
  }

  // ── 8. srcHash staleness ───────────────────────────────────────
  console.log("\n8. srcHash");
  {
    const english = new Map([["a", { name: "A", instructions: "Do it.", notes: "Fine." }],
                             ["b", { name: "B", instructions: "Go.", notes: "Ok." }]]);
    const file: TranslationFile = { locale: "es-419", sourceLocale: "en", exercises: {
      a: { name: "A-es", instructions: "Hazlo.", notes: "Bien.",
           srcHash: { name: srcHash("A"), instructions: srcHash("Do it."), notes: srcHash("Old notes.") } },
      z: { name: "Z", instructions: "", notes: "", srcHash: { name: "", instructions: "", notes: "" } },
    } };
    const rep2 = checkTranslations(english, file);
    check("detects the changed field only", rep2.stale, [{ id: "a", fields: ["notes"] }]);
    check("detects missing", rep2.missing, ["b"]);
    check("detects orphaned", rep2.orphaned, ["z"]);
    check("hash is stable & short", [srcHash("x"), srcHash("x").length], [srcHash("x"), 12]);
    if (existsSync("data/i18n/exercises.es-419.json")) {
      const live = loadSeedAssets().base.exercises;
      const map = new Map(live.map(e => [e.id, { name: e.name, instructions: e.instructions, notes: e.notes }]));
      for (const l of ["es-419", "pt-BR"] as const) {
        const f: TranslationFile = JSON.parse(readFileSync(`data/i18n/exercises.${l}.json`, "utf-8"));
        const s = checkTranslations(map, f);
        check(`${l}: repo translations all current`, [s.missing.length, s.stale.length], [0, 0]);
      }
    }
  }

  console.log(failed === 0 ? `\n✅ ALL I18N CHECKS PASSED (${passed})` : `\n❌ ${failed} FAILED, ${passed} passed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(err => { console.error(err); process.exit(1); });

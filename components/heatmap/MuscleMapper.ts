import { HeatmapData } from "../../src/types";

export function mapToBodyMusclesData(heatmapData: HeatmapData, mainColor: string = "#FCF259") {
  const result: Record<string, string> = {};

  heatmapData.forEach((data) => {
    // Only map if they actually trained it
    if (data.totalVolumeKg === 0 && data.totalSets === 0) return;

    // Map your highly specific IDs to the library's generic IDs
    switch (data.muscleId) {
      case "abs":
      case "obliques":
        result.abs = mainColor;
        break;
      case "chest":
        result.chest = mainColor;
        break;
      case "lats":
      case "lower-back":
      case "trapezius":
        result.back = mainColor; 
        break;
      case "front-deltoids":
      case "middle-deltoids":
      case "rear-deltoids":
        result.shoulders = mainColor;
        break;
      case "biceps":
        result.biceps = mainColor;
        break;
      case "triceps":
        result.triceps = mainColor;
        break;
      case "quads":
      case "adductors":
        result.frontLegs = mainColor;
        break;
      case "hamstrings":
      case "glutes":
      case "abductors":
        result.backLegs = mainColor;
        break;
      case "calves":
      case "tibialis-anterior":
        result.calves = mainColor;
        break;
    }
  });

  return result;
}
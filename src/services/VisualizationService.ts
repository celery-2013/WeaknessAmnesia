import type {
  DatabaseAdapter, DateRange, MuscleIntensity, MuscleGroupIntensity,
  HeatmapData, VolumeOverTime, TimeSeriesPoint,
} from "../types";
import {
  DEFAULT_STATS_POLICY, effectiveWeightCaseSql, volumeCaseSql, warmupFilterSql,
  type StatsPolicy,
} from "../domain/stats";
import { LocaleRef } from "../i18n/localeRef";
import { muscleName, muscleGroupName } from "../i18n/taxonomyNames";

/**
 * Computes visualization data (heatmap, charts) from workout history.
 * All queries hit the DB directly for efficiency — no hydration overhead.
 * Set inclusion and volume follow the given stats policy (see domain/stats).
 */
export class VisualizationService {
  constructor(private db: DatabaseAdapter, private localeRef: LocaleRef = new LocaleRef()) {}

  /**
   * Build MuscleIntensity for every muscle trained in the date range.
   * Separates primary vs. secondary activation for sets, volume, and time.
   */
  async getHeatmapData(range: DateRange, policy: StatsPolicy = DEFAULT_STATS_POLICY): Promise<HeatmapData> {
    // Query: for each muscle, aggregate sets/volume/time by activation type
    // Time per exercise entry = span from first to last completed set
    const rows = await this.db.getAllAsync<{
      muscle_id: string; muscle_name: string; muscle_group_id: string;
      activation_type: string;
      set_count: number; total_volume: number;
    }>(`
      SELECT
        m.id as muscle_id,
        m.name as muscle_name,
        m.muscle_group_id,
        em.activation_type,
        COUNT(s.id) as set_count,
        COALESCE(SUM(${volumeCaseSql(policy)}), 0) as total_volume
      FROM sets s
      JOIN exercise_entries ee ON ee.id = s.entry_id
      JOIN exercise_groups eg ON eg.id = ee.group_id
      JOIN workouts w ON w.id = eg.workout_id
      JOIN exercise_muscles em ON em.exercise_id = ee.exercise_id
      JOIN muscles m ON m.id = em.muscle_id
      WHERE w.status = 'completed'
        AND w.started_at >= ? AND w.started_at <= ?
        AND s.completed = 1
        ${warmupFilterSql(policy)}
      GROUP BY m.id, em.activation_type
    `, [range.from, range.to]);

    // Query time per muscle: estimate exercise duration per entry.
    // Duration = (max completed_at - min completed_at) in seconds, or set_count * 45 as fallback.
    const timeRows = await this.db.getAllAsync<{
      muscle_id: string; activation_type: string; total_time: number;
    }>(`
      SELECT
        em.muscle_id,
        em.activation_type,
        COALESCE(SUM(entry_times.duration_sec), 0) as total_time
      FROM (
        SELECT
          ee.exercise_id,
          ee.id as entry_id,
          CASE
            WHEN MAX(s.completed_at) IS NOT NULL AND MIN(s.completed_at) IS NOT NULL
            THEN (julianday(MAX(s.completed_at)) - julianday(MIN(s.completed_at))) * 86400 + 45
            ELSE COUNT(s.id) * 45
          END as duration_sec
        FROM exercise_entries ee
        JOIN exercise_groups eg ON eg.id = ee.group_id
        JOIN workouts w ON w.id = eg.workout_id
        JOIN sets s ON s.entry_id = ee.id AND s.completed = 1
          ${warmupFilterSql(policy)}
        WHERE w.status = 'completed'
          AND w.started_at >= ? AND w.started_at <= ?
        GROUP BY ee.id
      ) entry_times
      JOIN exercise_muscles em ON em.exercise_id = entry_times.exercise_id
      GROUP BY em.muscle_id, em.activation_type
    `, [range.from, range.to]);

    // Build the intensity map
    const intensityMap = new Map<string, MuscleIntensity>();

    for (const row of rows) {
      if (!intensityMap.has(row.muscle_id)) {
        intensityMap.set(row.muscle_id, {
          muscleId: row.muscle_id,
          muscleName: muscleName(row.muscle_id, this.localeRef.current),
          muscleGroupId: row.muscle_group_id,
          primarySets: 0, secondarySets: 0, totalSets: 0,
          primaryVolumeKg: 0, secondaryVolumeKg: 0, totalVolumeKg: 0,
          primaryTimeSeconds: 0, secondaryTimeSeconds: 0, totalTimeSeconds: 0,
        });
      }
      const mi = intensityMap.get(row.muscle_id)!;
      if (row.activation_type === "primary") {
        mi.primarySets = row.set_count;
        mi.primaryVolumeKg = row.total_volume;
      } else {
        mi.secondarySets = row.set_count;
        mi.secondaryVolumeKg = row.total_volume;
      }
      mi.totalSets = mi.primarySets + mi.secondarySets;
      mi.totalVolumeKg = mi.primaryVolumeKg + mi.secondaryVolumeKg;
    }

    for (const tr of timeRows) {
      const mi = intensityMap.get(tr.muscle_id);
      if (!mi) continue;
      if (tr.activation_type === "primary") {
        mi.primaryTimeSeconds = tr.total_time;
      } else {
        mi.secondaryTimeSeconds = tr.total_time;
      }
      mi.totalTimeSeconds = mi.primaryTimeSeconds + mi.secondaryTimeSeconds;
    }

    return Array.from(intensityMap.values());
  }

  /**
   * Group heatmap data by muscle group for grouped charts.
   */
  async getGroupedIntensity(range: DateRange, policy: StatsPolicy = DEFAULT_STATS_POLICY): Promise<MuscleGroupIntensity[]> {
    const heatmap = await this.getHeatmapData(range, policy);

    const groups = await this.db.getAllAsync<{
      id: string; name: string; region: string;
    }>("SELECT id, name, region FROM muscle_groups ORDER BY id");

    return groups.map(g => {
      const muscles = heatmap.filter(m => m.muscleGroupId === g.id);
      return {
        muscleGroupId: g.id,
        muscleGroupName: muscleGroupName(g.id, this.localeRef.current),
        region: g.region as MuscleGroupIntensity["region"],
        muscles,
        totalSets: muscles.reduce((s, m) => s + m.totalSets, 0),
        totalVolumeKg: muscles.reduce((s, m) => s + m.totalVolumeKg, 0),
        totalTimeSeconds: muscles.reduce((s, m) => s + m.totalTimeSeconds, 0),
      };
    }).filter(g => g.totalSets > 0);
  }

  /**
   * Volume over time — daily aggregation, optionally filtered by muscle or group.
   */
  async getVolumeOverTime(
    range: DateRange,
    grouping: "muscle" | "muscle_group" | "full_body",
    muscleOrGroupId?: string,
    policy: StatsPolicy = DEFAULT_STATS_POLICY,
  ): Promise<VolumeOverTime[]> {
    let muscleFilter = "";
    const params: unknown[] = [range.from, range.to];

    if (grouping === "muscle" && muscleOrGroupId) {
      muscleFilter = "AND em.muscle_id = ?";
      params.push(muscleOrGroupId);
    } else if (grouping === "muscle_group" && muscleOrGroupId) {
      muscleFilter = "AND m.muscle_group_id = ?";
      params.push(muscleOrGroupId);
    }

    const label = grouping === "full_body" ? "Full Body" : (muscleOrGroupId ?? "All");

    const rows = await this.db.getAllAsync<{
      day: string;
      set_count: number;
      volume: number;
      duration: number;
      total_reps: number;
      heaviest_weight: number;
      workout_count: number;
    }>(`
      WITH per_workout AS (
        SELECT
          DATE(w.started_at) as day,
          COUNT(s.id) as set_count,
          COALESCE(SUM(${volumeCaseSql(policy)}), 0) as volume,
          -- Once per workout: summing this per set row multiplied it by the set count.
          (julianday(w.finished_at) - julianday(w.started_at)) * 1440 as duration,
          COALESCE(SUM(s.reps), 0) as total_reps,
          COALESCE(MAX(${effectiveWeightCaseSql(policy)}), 0) as heaviest_weight
        FROM sets s
        JOIN exercise_entries ee ON ee.id = s.entry_id
        JOIN exercise_groups eg ON eg.id = ee.group_id
        JOIN workouts w ON w.id = eg.workout_id
        ${grouping !== "full_body" ? `
          JOIN exercise_muscles em ON em.exercise_id = ee.exercise_id
          JOIN muscles m ON m.id = em.muscle_id
        ` : ""}
        WHERE w.status = 'completed'
          AND w.started_at >= ? AND w.started_at <= ?
          AND s.completed = 1
          ${warmupFilterSql(policy)}
          ${muscleFilter}
        GROUP BY w.id
      )
      SELECT
        day,
        SUM(set_count) as set_count,
        SUM(volume) as volume,
        COALESCE(SUM(duration), 0) as duration,
        SUM(total_reps) as total_reps,
        MAX(heaviest_weight) as heaviest_weight,
        COUNT(*) as workout_count
      FROM per_workout
      GROUP BY day
      ORDER BY day
    `, params);

    return [{
      grouping,
      label,
      series: rows.map(r => ({
        date: r.day,
        sets: r.set_count,
        volumeKg: r.volume,
        durationMinutes: Math.round(r.duration),
        totalReps: r.total_reps,
        heaviestWeightKg: r.heaviest_weight,
        workoutCount: r.workout_count
      })),
    }];
  }

}

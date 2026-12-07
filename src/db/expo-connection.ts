// TypeScript resolution fallback.
// Metro overrides this with expo-connection.web.ts or expo-connection.native.ts
// depending on the platform. This file exists so `tsc --noEmit` can resolve the import.
export { ExpoSqliteAdapter } from "./expo-connection.web";

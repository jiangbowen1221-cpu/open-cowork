export type AppMainView = "welcome" | "specialized-apps" | "memory-center";

export type AppPrimarySurface =
  | "settings"
  | "memory-center"
  | "chat"
  | "specialized-apps"
  | "welcome";

export interface PrimarySurfaceState {
  showSettings: boolean;
  activeSessionId: string | null;
  mainView: AppMainView;
}

export function resolvePrimarySurface({
  showSettings,
  activeSessionId,
  mainView,
}: PrimarySurfaceState): AppPrimarySurface {
  if (showSettings) return "settings";
  if (mainView === "memory-center") return "memory-center";
  if (activeSessionId) return "chat";
  if (mainView === "specialized-apps") return "specialized-apps";
  return "welcome";
}

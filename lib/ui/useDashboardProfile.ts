"use client";

import { useSyncExternalStore } from "react";
import { useLocalChoice } from "@/lib/prefs";
import { GridProfile } from "./dashboardLayout";
import { DESKTOP_MIN_PX, PROFILE_CHOICE_KEY, PROFILE_CHOICES, ProfileChoice, profileFor } from "./dashboardGrid";

const WIDE_QUERY = `(min-width: ${DESKTOP_MIN_PX}px)`;

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/**
 * Which of the grid dashboard's two layouts this device shows
 * (lib/ui/dashboardGrid.ts profileFor): the one for its width, or the one it
 * was told to always use, a choice kept on the device (an iPad Pro in
 * landscape is as wide as a laptop, but may want the tablet's layout).
 *
 * - profile: the layout to draw; byWidth: the one its width alone picks.
 * - loaded: false until the device's choice has been read, so the dashboard
 *   doesn't draw one layout and then jump to the other.
 */
export function useDashboardProfile(): {
  profile: GridProfile;
  byWidth: GridProfile;
  choice: ProfileChoice;
  setChoice: (choice: ProfileChoice) => void;
  loaded: boolean;
} {
  const wide = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false
  );
  const { value, setValue, loaded } = useLocalChoice<ProfileChoice>(PROFILE_CHOICE_KEY, PROFILE_CHOICES, "auto");
  const byWidth = profileFor(wide ? DESKTOP_MIN_PX : 0, "auto");
  return { profile: profileFor(wide ? DESKTOP_MIN_PX : 0, value), byWidth, choice: value, setChoice: setValue, loaded };
}

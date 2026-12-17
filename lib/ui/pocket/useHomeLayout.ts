"use client";

import { useMemo } from "react";
import { changeProfile, profileLayout, resetProfile } from "../dashboardGrid";
import { NormalizedLayout, ProfileLayout } from "../dashboardLayout";
import { useDashboardLayout } from "../useDashboardLayout";
import { HOME_SECTIONS_KEY, parseSections, profileFromSections } from "./homeSections";
import { usePocketPref } from "./prefs";

/**
 * Pocket's Home as the tablet & phone layout (lib/ui/dashboardGrid.ts), the
 * one the iPad shows too, so it's arranged in one place.
 *
 * - p: that layout once someone has arranged it; until then, this phone's
 *   own sections from before, read as its cards (profileFromSections), so
 *   a phone looks as it did. Reading writes nothing.
 * - change(f): saves `f` applied to what Home shows, as the shared layout:
 *   the first change keeps the phone's arrangement and makes it everyone's.
 * - reset(): the shared layout follows Classic's choices again, and this
 *   phone forgets its old sections (Home's default: Coming up, Accounts,
 *   Budgets, Recent activity).
 */
export function useHomeLayout() {
  const { layout, navHrefs, update } = useDashboardLayout();
  const [stored, setStored] = usePocketPref(HOME_SECTIONS_KEY, "");
  const home = (l: NormalizedLayout): ProfileLayout => l.profiles.tablet ?? profileFromSections(parseSections(stored), profileLayout(l, "tablet"));
  const p = useMemo(
    () => (layout ? (layout.profiles.tablet ?? profileFromSections(parseSections(stored), profileLayout(layout, "tablet"))) : null),
    [layout, stored]
  );
  return {
    layout,
    p,
    navHrefs,
    update,
    change: (f: (q: ProfileLayout) => ProfileLayout) => update((l) => changeProfile({ ...l, profiles: { ...l.profiles, tablet: home(l) } }, "tablet", f)),
    reset: () => {
      setStored("");
      update((l) => resetProfile(l, "tablet"));
    },
  };
}

import { describe, expect, it } from "vitest";
import { attentionOptions, setAttentionKind, setAttentionOptions } from "../cardOptions";
import { normalizeLayout } from "../dashboardLayout";

describe("Needs attention's options", () => {
  it("list every kind, and stay on the dashboard when clear, until changed", () => {
    expect(attentionOptions(normalizeLayout(null))).toEqual({ off: [], hideWhenClear: false });
  });

  it("read a malformed entry as the defaults, keeping only kinds it knows", () => {
    const layout = normalizeLayout({ order: [], hidden: [], cardOptions: { attention: { off: ["bills", "nope", "bills", 3], hideWhenClear: "yes" } } });
    expect(attentionOptions(layout)).toEqual({ off: ["bills"], hideWhenClear: false });
    expect(normalizeLayout({ order: [], hidden: [], cardOptions: [] as never }).cardOptions).toEqual({});
  });

  it("turn a kind off and on, and keep keys a newer build added", () => {
    let layout = normalizeLayout({ order: [], hidden: [], cardOptions: { attention: { future: 1 }, other: { x: 2 } } });
    layout = setAttentionKind(layout, "check", false);
    layout = setAttentionKind(layout, "cards", false);
    layout = setAttentionKind(layout, "check", true);
    layout = setAttentionOptions(layout, { hideWhenClear: true });
    expect(attentionOptions(layout)).toEqual({ off: ["cards"], hideWhenClear: true });
    expect(layout.cardOptions.attention.future).toBe(1);
    expect(layout.cardOptions.other).toEqual({ x: 2 });
  });
});

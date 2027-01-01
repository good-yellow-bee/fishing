import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(`${import.meta.dirname}/index.css`, "utf8");
const sideways = css.slice(css.indexOf("@media (max-height: 500px) {"));

function narrowCard(orientation?: "portrait" | "landscape") {
  const condition = orientation ? ` and (orientation: ${orientation})` : "";
  return css.split(`@media (max-width: 520px)${condition} {`).slice(1).map((part) => part.split("\n}")[0]).join("\n");
}

describe("the catch card on an upright phone", () => {
  it("leaves the portrait above a scrolling result, with the catch and actions first", () => {
    const upright = narrowCard("portrait");
    expect(narrowCard()).toMatch(/\.landed-card \{[^}]*overflow-y: auto;/);
    expect(upright).toMatch(/\.landed-card \{[^}]*display: flex;/);
    expect(upright).toMatch(/\.landed-card:not\(\[data-release-retry\], :has\(\.warn\)\) \{[^}]*max-height: max\(16%, var\(--catch-height, 132px\)\);/);
    expect(upright).toMatch(/\.landed-card h2,[^}]*\.landed-card \.catch-score \{[^}]*order: -2;/);
    expect(upright).toMatch(/\.landed-card \.catch-actions \{[^}]*order: -1;/);
    expect(upright).toMatch(/\.landed-card \.catch-actions \.quiet \{[^}]*order: 1;/);
  });

  it("scrolls to the focus ring without resizing the card when a mouse takes over", () => {
    const upright = narrowCard("portrait");
    expect(upright).not.toContain(":focus-visible");
    expect(upright).toMatch(/\.landed-card \{[^}]*scroll-padding-block: 5px;/);
  });

  it("keeps the first two actions in tab order after release, including links", () => {
    const upright = narrowCard("portrait");
    expect(upright).not.toContain("button:nth-of-type");
    expect(upright).toMatch(/\.catch-actions :nth-child\(-n \+ 2 of \.panel-btn\) \{[^}]*order: -1;/);
  });

  it("leaves the old Release target free of actions, even when the confirmation wraps", () => {
    const upright = narrowCard("portrait");
    expect(upright).toMatch(/\.catch-actions \.released \{[^}]*grid-column: 1;/);
    expect(upright).toMatch(/\.released ~ \.panel-btn \{[^}]*grid-column: 2;/);
    expect(upright).toMatch(/\.released \+ \.panel-btn \{[^}]*min-height: 56px;/);
    expect(upright).not.toContain("height: 288px");
    expect(upright).toMatch(/\.landed-card\[data-release-retry\] \{[^}]*height: 100%;[^}]*align-content: flex-start;/);
  });

  it("allows extra lines for a long name and a release bonus", () => {
    const upright = narrowCard("portrait");
    expect(upright).toMatch(/\.landed-card\[data-release-bonus\] \{[^}]*--catch-height: 168px;/);
    const small = css.split("@media (max-width: 359px) and (orientation: portrait) {")[1]?.split("\n}")[0] ?? "";
    expect(small).toMatch(/html\[data-text-size="larger"\] \.landed-card \{[^}]*--catch-height: 168px;/);
    expect(small).toMatch(/\.landed-card\[data-release-bonus\] \{[^}]*--catch-height: 228px;/);
  });
});

describe("the catch card on a phone held sideways", () => {
  it("stops under the header and scrolls, so the fish's name never runs off the top", () => {
    const block = /\n  \.landed-card \{([^}]*)\}/.exec(sideways)?.[1];
    expect(block).toContain("max-height: calc(100% - var(--hud-bottom, 52px) - 14px);");
    expect(block).toContain("overflow-y: auto;");
  });

  it("keeps Release and Keep fishing pinned at its foot while the rest scrolls", () => {
    const block = /\n  \.landed-card \.catch-actions \{([^}]*)\}/.exec(sideways)?.[1];
    expect(block).toContain("position: sticky;");
  });
});

describe("the first-cast coach on a phone held sideways", () => {
  it("keeps the stance chip on one line short of the coach, and drops the step chips with larger text", () => {
    expect(sideways).toMatch(/\.scene-wrap\[data-walkthrough="1"\] \.stance-chip \{[^}]*max-width: calc\(\(33vw - 16px\) \/ var\(--text-zoom, 1\)\);[^}]*text-overflow: ellipsis;/);
    expect(sideways).toMatch(/html\[data-text-size\] \.walkthrough ol \{\n    display: none;/);
  });
});

describe("the walking stick on a phone held sideways", () => {
  it("has the hint start beside it at any text size (the stick keeps its size on every touch screen)", () => {
    expect(sideways).toMatch(/\n  \.hint \{[^}]*left: calc\(114px \/ var\(--text-zoom, 1\)\);/);
    expect(sideways).toMatch(/html\[data-hand="left"\] \.hint \{\n    right: calc\(114px \/ var\(--text-zoom, 1\)\);/);
  });
});

describe("the catch card's pinned buttons", () => {
  it("sit on solid paper in landscape, so the scrolled-under text never shows through", () => {
    for (const block of [narrowCard("landscape"), sideways]) {
      expect(/\n  \.landed-card \.catch-actions \{([^}]*position: sticky;[^}]*)\}/.exec(block)?.[1]).toContain("background: rgb(239, 224, 194);");
    }
  });
});

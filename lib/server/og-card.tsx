// Share pictures (og:image) for links posted on Reddit, Slack, X, LinkedIn and iMessage.
// Drawn on the server with next/og in the site's look: cream page, chunky dark outlines, yellow sticker.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

import { OG_SIZE } from "../og-meta";

export { OG_SIZE, OG_TYPE } from "../og-meta";

const INK = "#1d1a2b";
const BG = "#fff7ec";
const SUN = "#ffd43b";
const PINK = "#ff5d8f";

let fonts: Promise<{ name: string; data: Buffer; weight: 700 | 900; style: "normal" }[]> | null = null;
function loadFonts() {
  fonts ??= Promise.all(
    ([700, 900] as const).map(async (weight) => ({
      name: "Nunito",
      data: await readFile(join(process.cwd(), `lib/og-fonts/nunito-${weight}.ttf`)),
      weight,
      style: "normal" as const,
    })),
  );
  return fonts;
}

export interface OgCard {
  /** Small line above the title, e.g. the company name. */
  eyebrow?: string;
  title: string;
  /** Up to 3 short facts shown as stickers, e.g. pay, place, "Remote". */
  chips?: string[];
  /** Line under the stickers. */
  footnote?: string;
}

/** Shrink long titles so they fit in 3 lines. */
function titleSize(t: string) {
  if (t.length <= 28) return 84;
  if (t.length <= 48) return 72;
  if (t.length <= 70) return 60;
  return 50;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// Share images for jobs, companies and landing pages are drawn on request (not stored as ISR), so
// keep them in Vercel's CDN for a week and in browsers and link-preview bots for a day.
const OG_CACHE = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800";

export async function ogImage(card: OgCard): Promise<ImageResponse> {
  const title = clip(card.title, 110);
  const chips = (card.chips ?? []).filter(Boolean).slice(0, 3);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BG, padding: 44, fontFamily: "Nunito" }}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            background: "#ffffff",
            border: `6px solid ${INK}`,
            borderRadius: 36,
            boxShadow: `10px 10px 0 ${INK}`,
            padding: "44px 56px",
            color: INK,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", fontSize: 34, fontWeight: 900 }}>
            <div style={{ display: "flex", background: SUN, border: `4px solid ${INK}`, borderRadius: 14, padding: "2px 14px", marginRight: 10, transform: "rotate(-2deg)" }}>tech</div>
            <div style={{ display: "flex" }}>jobboard</div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center" }}>
            {card.eyebrow && <div style={{ display: "flex", fontSize: 38, fontWeight: 700, color: "#5b5570", marginBottom: 10 }}>{clip(card.eyebrow, 60)}</div>}
            <div style={{ display: "flex", fontSize: titleSize(title), fontWeight: 900, lineHeight: 1.08, letterSpacing: -1 }}>{title}</div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex" }}>
              {chips.map((c, i) => (
                <div
                  key={c}
                  style={{
                    display: "flex",
                    fontSize: 30,
                    fontWeight: 900,
                    background: i === 0 ? SUN : "#ffffff",
                    border: `4px solid ${INK}`,
                    borderRadius: 999,
                    padding: "6px 22px",
                    marginRight: 14,
                  }}
                >
                  {clip(c, 34)}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", fontSize: 26, fontWeight: 900, color: "#ffffff", background: PINK, border: `4px solid ${INK}`, borderRadius: 999, padding: "6px 20px" }}>
              Free
            </div>
          </div>
          {card.footnote && <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#5b5570", marginTop: 18 }}>{card.footnote}</div>}
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await loadFonts(), headers: { "cache-control": OG_CACHE } },
  );
}

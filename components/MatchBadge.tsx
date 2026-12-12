import { matchTone } from "@/lib/ai-match";

/** Round sticker showing a match percentage. */
export function MatchBadge({ score, size = "sm" }: { score: number; size?: "sm" | "lg" }) {
  return (
    <div className={`match ${matchTone(score)} ${size}`} style={{ ["--p" as string]: score }} role="img" aria-label={`${score}% match`}>
      <span>
        {score}
        <small>%</small>
      </span>
    </div>
  );
}

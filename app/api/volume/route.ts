import { getStories } from "@/lib/stories";

export const dynamic = "force-dynamic";

/** Featured market volume; avoids a separate whole-exchange crawl on every cold start. */
export async function GET() {
  try {
    const stories = await getStories();
    const seen = new Set<string>();
    const categories = new Map<string, number>();
    let day = 0, events = 0;
    for (const story of stories) for (const leg of story.legs) {
      if (seen.has(leg.eventTicker)) continue;
      seen.add(leg.eventTicker);
      const volume = Math.max(0, leg.vol24h ?? 0);
      day += volume;
      if (volume > 0) events++;
      categories.set(story.group, (categories.get(story.group) ?? 0) + volume);
    }
    return Response.json({day, live: day, finished: 0, events, scope: "featured", at: Date.now(),
      byCategory: [...categories].map(([name, day]) => ({name, day})).sort((a,b) => b.day-a.day)});
  } catch (e) {
    console.error("volume", e);
    return Response.json({ error: "Volume unavailable" }, { status: 502 });
  }
}

import { closeSync, existsSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data-dir";
import { db } from "./db";
import type { Point, Story } from "./types";

const EVERY = 60_000;
const RETENTION = 10 * 24 * 60 * EVERY;
const g = globalThis as unknown as { __historyReady?: boolean; __recorder?: ReturnType<typeof setInterval> };

class LegacyHistoryError extends Error {}

/** Import the legacy JSON one point at a time, without retaining the whole file. */
function migrate() {
  const d = db();
  d.exec(`CREATE TABLE IF NOT EXISTS history_points (
    story TEXT NOT NULL, t INTEGER NOT NULL, v REAL NOT NULL, PRIMARY KEY(story,t)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS history_time ON history_points(t);
  CREATE TABLE IF NOT EXISTS history_meta (key TEXT PRIMARY KEY);`);
  if (d.prepare("SELECT 1 FROM history_meta WHERE key='legacy'").get()) return;
  const file = path.join(DATA_DIR, "snapshots.json");
  const insert = d.prepare("INSERT OR IGNORE INTO history_points VALUES (?,?,?)");
  const cutoff = Date.now() - RETENTION;
  d.exec("BEGIN");
  try {
    if (existsSync(file)) {
      const fd = openSync(file, "r");
      const chunk = Buffer.alloc(64 * 1024);
      // JSON emitted by the old recorder is ASCII for generated IDs and numeric points.
      const decoder = new TextDecoder();
      let buffer = "", story: string | undefined, started = false, ended = false;
      try {
        for (;;) {
          const n = readSync(fd, chunk);
          buffer += decoder.decode(chunk.subarray(0, n), { stream: n > 0 });
          for (;;) {
            if (ended) break;
            buffer = buffer.replace(/^[\s,]+/, "");
            if (!started) {
              if (!buffer) break;
              if (buffer[0] !== "{") throw new LegacyHistoryError("Invalid legacy history");
              started = true; buffer = buffer.slice(1); continue;
            }
            if (story === undefined) {
              if (buffer[0] === "}") { ended = true; buffer = buffer.slice(1); break; }
              const key = buffer.match(/^("(?:[^"\\]|\\.)*")\s*:\s*\[/);
              if (!key) break;
              story = JSON.parse(key[1]); buffer = buffer.slice(key[0].length);
            } else {
              if (buffer[0] === "]") { story = undefined; buffer = buffer.slice(1); continue; }
              const end = buffer.indexOf("}");
              if (end < 0) break;
              const p = JSON.parse(buffer.slice(0, end + 1)) as Point;
              if (Number.isFinite(p.t) && Number.isFinite(p.v) && p.t >= cutoff) insert.run(story!, p.t, p.v);
              buffer = buffer.slice(end + 1);
            }
          }
          if (buffer.length > 1024 * 1024) throw new LegacyHistoryError("Invalid oversized history entry");
          if (!n) break;
        }
        if (!ended || buffer.trim()) throw new LegacyHistoryError("Incomplete legacy history");
      } finally { closeSync(fd); }
    }
    d.prepare("INSERT INTO history_meta VALUES ('legacy')").run();
    d.exec("COMMIT");
  } catch (error) {
    d.exec("ROLLBACK");
    if (!(error instanceof LegacyHistoryError || error instanceof SyntaxError)) throw error;
    // Preserve the source and leave migration unmarked for retry after a restart.
    // A broken legacy file must not prevent new history or page rendering.
    console.warn("Legacy history import skipped; snapshots.json preserved:", error.message);
  }
}
function ready() {
  if (!g.__historyReady) { migrate(); g.__historyReady = true; }
  return db();
}
export function record(stories: Story[]) {
  const d = ready(), now = Date.now();
  const last = d.prepare("SELECT t FROM history_points WHERE story=? ORDER BY t DESC LIMIT 1");
  const insert = d.prepare("INSERT OR IGNORE INTO history_points VALUES (?,?,?)");
  d.exec("BEGIN");
  try {
    for (const s of stories) {
      const previous = last.get(s.id) as { t: number } | undefined;
      if ((!previous || now - previous.t >= EVERY - 5000) && Number.isFinite(s.index)) insert.run(s.id, now, s.index);
    }
    d.prepare("DELETE FROM history_points WHERE t < ?").run(now - RETENTION);
    d.exec("COMMIT");
  } catch (error) { d.exec("ROLLBACK"); throw error; }
}
export function recorded(id: string): Point[] {
  return ready().prepare("SELECT t,v FROM history_points WHERE story=? AND t>=? ORDER BY t DESC LIMIT 14400")
    .all(id, Date.now() - RETENTION).reverse() as Point[];
}
export function keepRecording(load: () => Promise<Story[]>) {
  if (g.__recorder || process.env.DISABLE_HISTORY_RECORDING === "1") return;
  let pending = false;
  g.__recorder = setInterval(() => {
    if (pending) return;
    pending = true;
    void load().catch(error => console.error("History refresh failed", error)).finally(() => { pending = false; });
  }, EVERY);
  g.__recorder.unref?.();
}

import type { Prompt } from "./types.ts";

export const PROMPTS: Prompt[] = [
  {
    id: "limiter",
    kicker: "A request arrives",
    title: "Put a rate limiter in front of a public API.",
    ask: "Who is counted, where the count lives, and what the caller receives when they are over the line.",
    placement:
      "Right hand for the identity being counted. Chest for the allow-or-refuse decision. Hips for the counter. Left hand for the response that leaves. Head for the status the client sees.",
    rubric: [
      { id: "identity", label: "identity", pattern: /\b(ip|user|api key|token|tenant|principal)\b/i },
      { id: "window", label: "window", pattern: /token bucket|leaky bucket|fixed window|sliding window|\bwindow\b/i },
      { id: "storage", label: "storage", pattern: /\b(redis|memory|counter|store|datastore)\b/i },
      { id: "decision", label: "decision", pattern: /\b(429|reject|allow|throttle|shed|deny)\b/i },
      { id: "burst", label: "burst", pattern: /\b(burst|distributed|race|clock|sync)\b/i },
    ],
  },
  {
    id: "byte",
    kicker: "The first byte",
    title: "Follow a URL from submit to the first byte of HTML.",
    ask: "Name the hops that can fail, and the ones a cache is allowed to skip.",
    placement:
      "Head for the name lookup and the secure handshake. Right hand for the connection coming in. Chest for an edge cache hit. Hips for the origin that actually renders. Left hand for the bytes going back out.",
    rubric: [
      { id: "dns", label: "dns", pattern: /\bdns\b|resolv/i },
      { id: "tls", label: "tls", pattern: /\btls\b|\bhttps\b|handshake|certificate/i },
      { id: "edge", label: "edge", pattern: /\b(cdn|edge|cache)\b/i },
      { id: "transport", label: "transport", pattern: /\b(tcp|quic|http\/2|http\/3|connection)\b/i },
      { id: "origin", label: "origin", pattern: /\b(origin|server|render|html)\b/i },
    ],
  },
  {
    id: "feed",
    kicker: "The feed",
    title: "Design the read path of a social feed.",
    ask: "Someone follows 500 accounts. How does their next page get built, and what is allowed to be slightly old?",
    placement:
      "Hips for where timelines live. Right hand for a new post arriving. Chest for ranking. Left hand for the page the reader gets. Head for what the client is allowed to cache.",
    rubric: [
      { id: "fanout", label: "fanout", pattern: /fan-?out|\b(push|pull|hybrid)\b/i },
      { id: "rank", label: "rank", pattern: /\b(rank|score|chronolog\w*)\b/i },
      { id: "timeline", label: "timeline", pattern: /\b(redis|cassandra|postgres|timeline|store)\b/i },
      { id: "page", label: "page", pattern: /\b(cursor|page|limit|pagination)\b/i },
      { id: "stale", label: "staleness", pattern: /\b(stale|eventually|consistent|cache)\b/i },
    ],
  },
  {
    id: "price",
    kicker: "Yesterday's price",
    title: "Users saw a stale price after a deploy.",
    ask: "Walk the layers between the number on screen and the source of truth, and how you would prove the fix.",
    placement:
      "Head for the symptom on screen. Chest for the cache that is lying. Hips for the source of truth. Right hand for the write that should have invalidated. Left hand for the response still being served.",
    rubric: [
      { id: "symptom", label: "symptom", pattern: /\b(stale|old|wrong|yesterday)\b/i },
      { id: "layer", label: "layer", pattern: /\b(cdn|browser|redis|varnish|cache)\b/i },
      { id: "invalidate", label: "invalidation", pattern: /invalidat|purge|\bttl\b|\btag\b/i },
      { id: "truth", label: "source of truth", pattern: /source of truth|\bdatabase\b|\borigin\b/i },
      { id: "proof", label: "proof", pattern: /\b(etag|header|log|metric|reproduc\w*|trace)\b/i },
    ],
  },
];

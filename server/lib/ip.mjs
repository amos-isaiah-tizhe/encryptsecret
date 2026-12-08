// Rate-limit key for a client IP. IPv6 clients are bucketed by /64 (a single
// subscriber typically controls the whole /64, so per-address limits are useless).
export function ipKey(raw) {
  if (!raw || typeof raw !== "string") return "unknown";
  let ip = raw.trim().toLowerCase().split("%")[0];
  if (ip.startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7); // IPv4-mapped
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.padStart(4, "0")).join(":") + "::/64";
}

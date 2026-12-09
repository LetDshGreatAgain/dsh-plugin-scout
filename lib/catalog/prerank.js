const PROFILE_BOOST = 0.15;
const DEFAULT_LIMIT = 12;
function haystackOf(entry) {
    return [entry.repo, entry.name, entry.description, ...(entry.keywords ?? [])].join(' ').toLowerCase();
}
function hitsOf(entry, profile) {
    if (!profile)
        return 0;
    const hay = haystackOf(entry);
    const terms = [...(profile.stacks ?? []), ...(profile.languages ?? []), ...(profile.tasks ?? [])];
    let hits = 0;
    for (const term of terms) {
        const needle = term.trim().toLowerCase();
        if (needle && hay.includes(needle))
            hits += 1;
    }
    return hits;
}
function avoided(entry, profile) {
    if (!profile?.avoid?.length)
        return false;
    const hay = haystackOf(entry);
    return profile.avoid.some((term) => {
        const needle = term.trim().toLowerCase();
        return needle.length > 0 && hay.includes(needle);
    });
}
/**
 * 预排：BM25 × 成熟度 × 画像命中。
 * score = bm25 * (0.5 + maturity/100) * (1 + 0.15 * profileHits)
 */
export function prerank(candidates, options = {}) {
    const limit = options.limit ?? DEFAULT_LIMIT;
    const ranked = [];
    for (const { entry, bm25 } of candidates) {
        if (avoided(entry, options.profile))
            continue;
        const profileHits = hitsOf(entry, options.profile);
        const maturity = Math.max(0, Math.min(100, entry.maturity ?? 0));
        const score = bm25 * (0.5 + maturity / 100) * (1 + PROFILE_BOOST * profileHits);
        ranked.push({ entry, score, bm25, profileHits });
    }
    ranked.sort((a, b) => b.score - a.score || a.entry.repo.localeCompare(b.entry.repo));
    return ranked.slice(0, limit);
}

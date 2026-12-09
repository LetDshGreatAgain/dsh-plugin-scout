const PROFILE_BOOST = 0.15;
const DEFAULT_LIMIT = 12;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/**
 * 画像词条匹配：中文按子串（「游戏开发」是完整语义单元），
 * 拉丁词按词边界（避免 go 命中 google、ts 命中 results）；单字符拉丁词一律不算命中。
 */
export function matchesTerm(haystack, term) {
    const needle = term.trim().toLowerCase();
    if (!needle)
        return false;
    if (CJK.test(needle))
        return haystack.includes(needle);
    if (needle.length < 2)
        return false;
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(needle)}([^a-z0-9]|$)`).test(haystack);
}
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
        if (matchesTerm(hay, term))
            hits += 1;
    }
    return hits;
}
function avoided(entry, profile) {
    if (!profile?.avoid?.length)
        return false;
    const hay = haystackOf(entry);
    return profile.avoid.some((term) => matchesTerm(hay, term));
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

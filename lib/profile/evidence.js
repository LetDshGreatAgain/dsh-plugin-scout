export function evidenceKey(field, term) {
    return `${field}:${term.trim().toLowerCase()}`;
}
/** 合并证据，返回达到阈值（出现次数 + 覆盖会话数）的词条。A/B 共用。 */
export function mergeEvidence(current, proposed, minSessions = 2, minCount = 2) {
    const evidence = { ...current };
    const accepted = [];
    const rejected = [];
    for (const item of proposed) {
        const key = evidenceKey(item.field, item.term);
        const previous = evidence[key];
        // 重新扫描得到的是全量值，取最新即可（幂等）；手工写入的证据只增不减
        const merged = {
            count: previous?.origin === 'manual' ? Math.max(previous.count, item.count) : item.count,
            sessions: Math.max(previous?.sessions ?? 0, item.sessions),
            lastSeen: laterOf(previous?.lastSeen, item.lastSeen),
            origin: previous?.origin === 'manual' ? 'manual' : 'distill',
        };
        evidence[key] = merged;
        if (merged.count >= minCount && merged.sessions >= minSessions)
            accepted.push(item);
        else
            rejected.push(item);
    }
    return { evidence, accepted, rejected };
}
function laterOf(a, b) {
    if (!a)
        return b;
    return Date.parse(a) >= Date.parse(b) ? a : b;
}
/** 把通过的词条按字段聚成 store 的入参。 */
export function toProfileTerms(accepted) {
    const terms = {};
    for (const item of accepted) {
        const list = terms[item.field] ?? [];
        if (!list.includes(item.term))
            list.push(item.term);
        terms[item.field] = list;
    }
    return terms;
}

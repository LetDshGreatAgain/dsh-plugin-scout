import { buildIndexDocs, search } from '../catalog/bm25.js';
import { NO_INDEX_GUIDANCE } from './plan.js';
const ZERO_HIT_HINT = '没有匹配。放宽关键词再试，或换个说法描述你真正想做的事。';
export async function scoutFind(args, deps) {
    const index = await deps.loadIndex();
    if (!index || index.entries.length === 0)
        return { ok: false, guidance: NO_INDEX_GUIDANCE };
    const limit = Math.max(1, Math.min(args.limit ?? 10, 20));
    const query = [args.query ?? '', ...(args.keywords ?? [])].join(' ').trim();
    const docs = buildIndexDocs(index.entries);
    const hits = search(docs, query, limit);
    const byRepo = new Map(index.entries.map((entry) => [entry.repo, entry]));
    const result = {
        ok: true,
        query,
        hits: hits.flatMap((hit) => {
            const entry = byRepo.get(hit.id);
            if (!entry)
                return [];
            return [
                {
                    repo: entry.repo,
                    name: entry.name,
                    description: entry.description,
                    maturity: entry.maturity,
                    score: Math.round(hit.score * 1000) / 1000,
                    variants: (entry.variants ?? []).map((variant) => ({
                        type: variant.type,
                        installTarget: variant.installTarget ?? null,
                    })),
                    links: entry.links,
                },
            ];
        }),
        total: index.entries.length,
    };
    if (result.hits.length === 0)
        result.hint = ZERO_HIT_HINT;
    return result;
}

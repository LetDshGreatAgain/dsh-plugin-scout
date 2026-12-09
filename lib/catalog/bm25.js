const K1 = 1.2;
const B = 0.75;
const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
/** 单字噪声：这些字出现在几乎每段中文里，保留会压过真正的关键词。 */
const CJK_STOP = new Set('的了和是在把个这那有为与及等很都就我你他她它吗呢吧啊么与之其以对而不于也就说要看可会能上下里中'.split(''));
/**
 * 切词：拉丁/数字按非字母数字切成词；CJK 逐字 + 相邻双字（零依赖下对中文短语最实用）。
 */
export function tokenize(text) {
    const tokens = [];
    const lower = text.toLowerCase();
    let latin = '';
    let cjkRun = [];
    const flushLatin = () => {
        if (latin) {
            tokens.push(...lemma(latin));
            latin = '';
        }
    };
    const flushCjk = () => {
        if (cjkRun.length === 0)
            return;
        const joined = cjkRun.join('');
        for (let i = 0; i < joined.length; i += 1) {
            const single = joined[i];
            if (!CJK_STOP.has(single))
                tokens.push(single);
            if (i + 1 < joined.length)
                tokens.push(joined.slice(i, i + 2));
        }
        cjkRun = [];
    };
    for (const ch of lower) {
        if (CJK.test(ch)) {
            flushLatin();
            cjkRun.push(ch);
        }
        else if (/[a-z0-9]/.test(ch)) {
            flushCjk();
            latin += ch;
        }
        else {
            flushLatin();
            flushCjk();
        }
    }
    flushLatin();
    flushCjk();
    return tokens;
}
/** 字段权重：名字最像，关键词次之，描述里的词最泛。 */
const FIELD_WEIGHTS = { name: 3, keywords: 2, description: 1, repo: 1 };
function weighted(field, weight) {
    if (!field)
        return [];
    const tokens = tokenize(field);
    return Array.from({ length: weight }, () => tokens).flat();
}
/** 一条索引记录 → 一篇检索文档（各字段按权重重复词条）。 */
export function buildIndexDocs(entries) {
    return entries.map((entry) => {
        const description = (entry.description ?? '').slice(0, 200);
        const text = [entry.repo, entry.name, description, ...(entry.keywords ?? [])].join(' ');
        const tokens = [
            ...weighted(entry.name, FIELD_WEIGHTS.name),
            ...weighted((entry.keywords ?? []).join(' '), FIELD_WEIGHTS.keywords),
            ...weighted(description, FIELD_WEIGHTS.description),
            ...weighted(entry.repo, FIELD_WEIGHTS.repo),
        ];
        return { id: entry.repo, text, tokens };
    });
}
/** 查询侧同义词扩展：中国用户口头语 → 索引里实际出现的英文/中文词。 */
const SYNONYMS = {
    pdf: ['document', '文档'],
    文档: ['document', 'doc', 'pdf'],
    文本: ['text', '文档', 'document'],
    提取: ['extract', 'parse', '抽取'],
    抽取: ['extract', 'parse'],
    表格: ['table', 'excel', 'xlsx'],
    幻灯片: ['slide', 'pptx', 'ppt'],
    ppt: ['pptx', 'slide'],
    excel: ['xlsx', 'table'],
    word: ['docx', '文档'],
    图片: ['image', 'picture'],
    截图: ['screenshot'],
    视频: ['video'],
    音频: ['audio', 'voice'],
    语音: ['voice', 'audio'],
    音乐: ['music'],
    网页: ['web', 'html'],
    爬虫: ['crawler', 'scrape'],
    翻译: ['translate', 'translation'],
    搜索: ['search'],
    检索: ['search', 'retrieval'],
    记忆: ['memory'],
    记忆库: ['memory'],
    上下文: ['context'],
    会话: ['session'],
    历史: ['history'],
    游戏: ['game', 'gamedev'],
    邮件: ['email', 'mail'],
    日历: ['calendar'],
    定时: ['cron', 'schedule'],
    任务: ['task', 'jobs'],
    图表: ['chart', 'plot', 'graph'],
    测试: ['test', 'testing'],
    代码: ['code'],
    文件: ['file'],
    文件夹: ['folder', 'directory'],
    数据库: ['database', 'sql'],
    浏览器: ['browser'],
    天气: ['weather'],
    通知: ['notify', 'notification'],
    部署: ['deploy', 'deployment'],
    监控: ['monitor'],
    加密: ['encrypt', 'crypto', 'security'],
    压缩: ['zip', 'compress'],
    代理: ['proxy'],
    缓存: ['cache'],
    插件: ['plugin'],
    技能: ['skill'],
    工具: ['tool'],
    模型: ['model', 'llm'],
    提示词: ['prompt'],
    工作流: ['workflow'],
    记住: ['memory', 'remember'],
    偏好: ['preference', 'profile'],
    个人: ['personal'],
    习惯: ['habit'],
    笔记: ['note', 'notes'],
    同步: ['sync'],
    导入: ['import'],
    导出: ['export'],
    生成: ['generate'],
    分析: ['analyze', 'analysis'],
    数据: ['data'],
    统计: ['stats', 'statistics'],
    界面: ['ui', 'interface'],
    主题: ['theme'],
    配置: ['config'],
    设置: ['config', 'settings'],
    安装: ['install'],
    管理: ['manage'],
};
/** 拉丁词归一到词根：英文复数在索引里常常是单数（plugins → plugin）。 */
function lemma(token) {
    if (token.length < 4 || !/^[a-z]+$/.test(token))
        return [token];
    if (token.endsWith('ies') && token.length > 4)
        return [token, `${token.slice(0, -3)}y`];
    if (token.endsWith('s') && !/(ss|us|is)$/.test(token))
        return [token, token.slice(0, -1)];
    return [token];
}
/** 一条查询 → 查询词（原词 + 同义词；复数还原已在 tokenize 内完成）。 */
export function expandTerms(query) {
    const base = tokenize(query);
    const extra = [];
    for (const token of base) {
        for (const synonym of SYNONYMS[token] ?? [])
            extra.push(...tokenize(synonym));
    }
    return [...new Set([...base, ...extra])];
}
function statsOf(docs) {
    const df = new Map();
    const tf = new Map();
    const lens = new Map();
    let total = 0;
    for (const doc of docs) {
        lens.set(doc.id, doc.tokens.length);
        total += doc.tokens.length;
        const freq = new Map();
        for (const token of doc.tokens)
            freq.set(token, (freq.get(token) ?? 0) + 1);
        tf.set(doc.id, freq);
        for (const token of freq.keys())
            df.set(token, (df.get(token) ?? 0) + 1);
    }
    return { avgLen: docs.length > 0 ? total / docs.length : 0, df, tf, lens };
}
function idf(df, total) {
    return Math.log(1 + (total - df + 0.5) / (df + 0.5));
}
/** BM25（k1=1.2, b=0.75）。空查询、无命中一律返回空数组。 */
export function search(docs, query, limit) {
    const terms = expandTerms(query);
    if (terms.length === 0 || docs.length === 0)
        return [];
    const { avgLen, df, tf, lens } = statsOf(docs);
    const phrase = query.toLowerCase().replace(/\s+/g, '');
    const usePhrase = phrase.length >= 4;
    const hits = [];
    for (const doc of docs) {
        const freq = tf.get(doc.id);
        if (!freq)
            continue;
        const len = lens.get(doc.id) ?? 0;
        let score = 0;
        for (const term of terms) {
            const f = freq.get(term) ?? 0;
            if (f === 0)
                continue;
            const termIdf = idf(df.get(term) ?? 0, docs.length);
            const norm = f + K1 * (1 - B + (B * len) / (avgLen || 1));
            score += termIdf * ((f * (K1 + 1)) / norm);
        }
        if (usePhrase && doc.text.toLowerCase().replace(/\s+/g, '').includes(phrase))
            score += 6;
        if (score > 0)
            hits.push({ id: doc.id, score, doc });
    }
    hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return hits.slice(0, Math.max(0, limit));
}

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
/** 每个字段最多保留的条目数，超出淘汰最旧的。 */
export const MAX_TERMS = 20;
export const DEFAULT_PROFILE_PATH = join(homedir(), '.dsh', 'scout', 'profile.json');
export function emptyProfile() {
    return { stacks: [], languages: [], tasks: [], avoid: [], disabled: false, updatedAt: new Date(0).toISOString() };
}
export function profilePath() {
    return DEFAULT_PROFILE_PATH;
}
function normalize(value) {
    return value.trim().replace(/\s+/g, ' ');
}
function mergeTerms(existing, incoming) {
    const merged = [...existing];
    for (const raw of incoming ?? []) {
        const term = normalize(raw);
        if (!term)
            continue;
        const index = merged.findIndex((item) => item.toLowerCase() === term.toLowerCase());
        if (index >= 0)
            continue;
        merged.push(term);
    }
    // 超出上限时淘汰最旧的（数组头部）
    return merged.slice(Math.max(0, merged.length - MAX_TERMS));
}
export async function readProfile(path = profilePath()) {
    try {
        const raw = await readFile(path, 'utf8');
        const parsed = JSON.parse(raw);
        return {
            stacks: Array.isArray(parsed.stacks) ? parsed.stacks : [],
            languages: Array.isArray(parsed.languages) ? parsed.languages : [],
            tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
            avoid: Array.isArray(parsed.avoid) ? parsed.avoid : [],
            disabled: parsed.disabled === true,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
            ...(parsed.evidence && typeof parsed.evidence === 'object' ? { evidence: parsed.evidence } : {}),
        };
    }
    catch {
        await backupCorrupt(path);
        return emptyProfile();
    }
}
async function backupCorrupt(path) {
    try {
        await readFile(path, 'utf8');
    }
    catch {
        return;
    }
    // 文件存在但读/解析失败：留档，绝不静默删除
    try {
        await rename(path, `${path}.bak`);
    }
    catch {
        // 改名失败（权限/占用）时保持原样
    }
}
export async function writeProfile(profile, path = profilePath()) {
    const next = { ...profile, updatedAt: new Date().toISOString() };
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
    await rename(tmp, path);
    return next;
}
/** 学一次：只增不删、去重、每字段上限 20。 */
export async function learn(terms, path = profilePath()) {
    const current = await readProfile(path);
    const next = {
        ...current,
        stacks: mergeTerms(current.stacks, terms.stacks),
        languages: mergeTerms(current.languages, terms.languages),
        tasks: mergeTerms(current.tasks, terms.tasks),
        avoid: mergeTerms(current.avoid, terms.avoid),
    };
    return writeProfile(next, path);
}
/** 给宿主模型看的画像摘要；disabled 或空画像返回 null。 */
export function summary(profile) {
    if (profile.disabled)
        return null;
    const parts = [];
    if (profile.stacks.length > 0)
        parts.push(`技术栈：${profile.stacks.slice(0, 5).join('、')}`);
    if (profile.languages.length > 0)
        parts.push(`语言：${profile.languages.slice(0, 5).join('、')}`);
    if (profile.tasks.length > 0)
        parts.push(`常做的事：${profile.tasks.slice(0, 4).join('、')}`);
    if (profile.avoid.length > 0)
        parts.push(`不想看到：${profile.avoid.join('、')}`);
    return parts.length > 0 ? parts.join('；') : null;
}
export async function setDisabled(disabled, path = profilePath()) {
    const current = await readProfile(path);
    return writeProfile({ ...current, disabled }, path);
}
export async function clear(path = profilePath()) {
    await writeProfile(emptyProfile(), path);
}

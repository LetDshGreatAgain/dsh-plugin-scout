import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
function dshHomeOf(deps) {
    return deps.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh');
}
/**
 * 从 profile 的 node_modules 里列出已安装的包名（含 @scope/name）。
 * 这是 plugin_manager 的只读替代：不执行安装，只作为 verify 的证据来源。
 */
export async function listInstalledPlugins(dshHome) {
    const names = new Set();
    const profilesDir = join(dshHome, 'profiles');
    if (!existsSync(profilesDir))
        return [];
    let profiles;
    try {
        profiles = await readdir(profilesDir);
    }
    catch {
        return [];
    }
    for (const profile of profiles) {
        const modulesDir = join(profilesDir, profile, 'node_modules');
        if (!existsSync(modulesDir))
            continue;
        let entries;
        try {
            entries = await readdir(modulesDir);
        }
        catch {
            continue;
        }
        for (const name of entries) {
            if (name.startsWith('.'))
                continue;
            if (name.startsWith('@')) {
                try {
                    for (const scoped of await readdir(join(modulesDir, name)))
                        names.add(`${name}/${scoped}`);
                }
                catch {
                    // 忽略不可读的 scope 目录
                }
            }
            else {
                names.add(name);
            }
        }
    }
    return [...names];
}
/** 只认 YAML frontmatter 里的 name/description 两行，够判断“这文件能当 skill 加载”。 */
export function hasFrontmatter(body) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body);
    if (!match)
        return false;
    const fields = match[1] ?? '';
    return /^name:\s*\S+/m.test(fields) && /^description:\s*\S+/m.test(fields);
}
export async function scoutVerify(args, deps) {
    const entry = await deps.loadEntry(args.name);
    if (!entry) {
        // 索引里没有，也可能是一个手动装好的本地 skill：直接看目录。
        const localDir = join(dshHomeOf(deps), 'skills', args.name);
        if (existsSync(join(localDir, 'SKILL.md'))) {
            const body = await readFile(join(localDir, 'SKILL.md'), 'utf8');
            if (hasFrontmatter(body)) {
                return { ok: true, evidence: ['skill dir present', 'frontmatter has name and description', 'not in index (local skill)'] };
            }
            return { ok: false, evidence: ['skill dir present'], remediation: 'SKILL.md 缺少 name/description frontmatter，补齐后重试。' };
        }
        return {
            ok: false,
            evidence: [],
            remediation: `索引里没有 ${args.name}，本机 skills 目录也没有。先用 scout_plan 检索，确认名字后再装。`,
        };
    }
    const evidence = [];
    const problems = [];
    const variants = entry.variants ?? [];
    if (variants.some((variant) => variant.type === 'skill')) {
        const skillDir = join(dshHomeOf(deps), 'skills', entry.name);
        if (!existsSync(skillDir)) {
            problems.push('skill 目录不存在');
        }
        else {
            evidence.push('skill dir present');
            try {
                const body = await readFile(join(skillDir, 'SKILL.md'), 'utf8');
                if (hasFrontmatter(body)) {
                    evidence.push('frontmatter has name and description');
                }
                else {
                    problems.push('SKILL.md 缺少 name/description frontmatter');
                }
            }
            catch {
                problems.push('SKILL.md 读不到');
            }
        }
    }
    if (variants.some((variant) => variant.type !== 'skill')) {
        const list = (await deps.listPlugins?.()) ?? [];
        const wanted = new Set([entry.name.toLowerCase(), ...variants.map((v) => (v.npmName ?? '').toLowerCase())]);
        const found = list.some((name) => wanted.has(name.toLowerCase()));
        if (found)
            evidence.push('bundle present in installed plugins');
        else
            problems.push('插件列表里没找到这个 bundle');
    }
    if (problems.length === 0) {
        return { ok: true, evidence };
    }
    const remediation = problems.some((problem) => problem.includes('frontmatter') || problem.includes('SKILL.md'))
        ? '删掉该 skill 目录后重新安装（scout_install），或手动补齐 frontmatter。'
        : problems.some((problem) => problem.includes('bundle'))
            ? '检查 plugin_manager 的输出，确认安装成功并重启 DSH 后重试验证。'
            : '确认安装命令是否真的写入了 ~/.dsh/skills 或插件列表。';
    return { ok: false, evidence, remediation };
}

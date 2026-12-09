#!/usr/bin/env node
import { readProfile, profilePath, summary } from './profile/store.js';
import { distill } from './profile/distill.js';
const FLAGS = new Set(['dry-run', 'json', 'since', 'min-sessions', 'min-count', 'exclude', 'sessions-root', 'profile']);
function parse(argv) {
    const args = [];
    const flags = new Map();
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token.startsWith('--')) {
            const [rawName, inline] = token.slice(2).split('=');
            const name = rawName ?? '';
            if (!FLAGS.has(name))
                continue;
            if (inline !== undefined) {
                flags.set(name, inline);
            }
            else if (name === 'dry-run' || name === 'json') {
                flags.set(name, true);
            }
            else {
                const value = argv[i + 1];
                if (value === undefined || value.startsWith('--')) {
                    flags.set(name, true);
                }
                else {
                    flags.set(name, value);
                    i += 1;
                }
            }
        }
        else {
            args.push(token);
        }
    }
    return { command: args[0] ?? 'help', args: args.slice(1), flags };
}
function stringFlag(parsed, name) {
    const value = parsed.flags.get(name);
    return typeof value === 'string' ? value : undefined;
}
function boolFlag(parsed, name) {
    return parsed.flags.get(name) === true;
}
function parseDays(value) {
    if (!value)
        return undefined;
    const match = /^(\d+)(?:d|day|days)?$/i.exec(value.trim());
    return match?.[1] ? Number(match[1]) : undefined;
}
function renderDistill(result, dryRun) {
    const lines = [];
    lines.push(`会话：扫描 ${result.scanned} 个，使用 ${result.used} 个，跳过 ${result.skipped} 个`);
    lines.push(`根目录：${result.root}`);
    if (result.accepted.length === 0) {
        lines.push('没有达到阈值的词条（需要 ≥2 次出现且覆盖 ≥2 个会话）。');
    }
    else {
        for (const hit of result.accepted) {
            const sampled = hit.titles.length > 0 ? `  例：${hit.titles[0]}` : '';
            lines.push(`[采纳] ${hit.field}:${hit.term}  ×${hit.count} / ${hit.sessions} 个会话${sampled}`);
        }
    }
    for (const hit of result.rejected.slice(0, 10)) {
        lines.push(`[跳过] ${hit.field}:${hit.term}  ×${hit.count} / ${hit.sessions} 个会话（未达阈值）`);
    }
    if (result.rejected.length > 10)
        lines.push(`[跳过] 其余 ${result.rejected.length - 10} 条略`);
    if (dryRun)
        lines.push('dry-run：未写入画像。');
    else if (result.written)
        lines.push(`画像已更新：${result.added.length} 条新增`);
    else
        lines.push('画像无变化（本轮没有新词条）。');
    return lines.join('\n');
}
async function main(argv) {
    const parsed = parse(argv);
    const [group, action] = [parsed.command, parsed.args[0]];
    if (group === 'profile' && action === 'distill') {
        const sinceDays = parseDays(stringFlag(parsed, 'since'));
        const minSessions = Number(stringFlag(parsed, 'min-sessions') ?? '2');
        const minCount = Number(stringFlag(parsed, 'min-count') ?? '2');
        const exclude = stringFlag(parsed, 'exclude');
        const dryRun = boolFlag(parsed, 'dry-run');
        const result = await distill({
            ...(stringFlag(parsed, 'sessions-root') ? { root: stringFlag(parsed, 'sessions-root') } : {}),
            ...(stringFlag(parsed, 'profile') ? { profilePath: stringFlag(parsed, 'profile') } : {}),
            ...(sinceDays ? { sinceDays } : {}),
            minSessions: Number.isFinite(minSessions) && minSessions > 0 ? minSessions : 2,
            minCount: Number.isFinite(minCount) && minCount > 0 ? minCount : 2,
            ...(exclude ? { exclude: [exclude] } : {}),
            dryRun,
        });
        if (boolFlag(parsed, 'json'))
            console.log(JSON.stringify(result, null, 2));
        else
            console.log(renderDistill(result, dryRun));
        return 0;
    }
    if (group === 'profile' && action === 'show') {
        const profile = await readProfile(stringFlag(parsed, 'profile') ?? profilePath());
        if (boolFlag(parsed, 'json')) {
            console.log(JSON.stringify(profile, null, 2));
            return 0;
        }
        const text = summary(profile);
        console.log(text ?? '画像是空的（或已禁用）。');
        console.log(`路径：${stringFlag(parsed, 'profile') ?? profilePath()}`);
        return 0;
    }
    console.log(`scout ${group === 'help' ? '' : group + ' '}用法：
  scout profile distill [--since 30d] [--min-sessions 2] [--min-count 2] [--dry-run] [--json]
                        [--exclude <workspace 子串>] [--sessions-root <dir>] [--profile <path>]
  scout profile show [--json] [--profile <path>]`);
    return group === 'help' ? 0 : 1;
}
main(process.argv.slice(2))
    .then((code) => {
    process.exitCode = code;
})
    .catch((error) => {
    console.error(`scout: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});

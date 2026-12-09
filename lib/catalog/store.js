import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isIndexFile } from './types.js';
/** 默认缓存根目录：~/.dsh/scout/cache */
export function defaultCacheDir() {
    return join(homedir(), '.dsh', 'scout', 'cache');
}
export const indexPath = (cacheDir) => join(cacheDir, 'index.json');
export const metaPath = (cacheDir) => join(cacheDir, 'meta.json');
export const entriesDir = (cacheDir) => join(cacheDir, 'entries');
/** 单条目分片文件名，与 M1 的 shardName 保持一致：owner__name.json */
export function shardName(repo) {
    return `${repo.replace('/', '__')}.json`;
}
async function readJson(file) {
    try {
        const text = await readFile(file, 'utf8');
        return JSON.parse(text);
    }
    catch {
        return null;
    }
}
/** 先写临时文件再 rename：Windows 上不能直接覆盖正在被读的文件。 */
async function writeAtomic(file, text) {
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, text, 'utf8');
    await rename(tmp, file);
}
export async function loadIndex(cacheDir) {
    const parsed = await readJson(indexPath(cacheDir));
    return isIndexFile(parsed) ? parsed : null;
}
export async function readMeta(cacheDir) {
    const parsed = await readJson(metaPath(cacheDir));
    if (!parsed || typeof parsed.fetchedAt !== 'number' || typeof parsed.url !== 'string')
        return null;
    return {
        url: parsed.url,
        source: typeof parsed.source === 'string' ? parsed.source : 'pages',
        etag: typeof parsed.etag === 'string' ? parsed.etag : null,
        fetchedAt: parsed.fetchedAt,
        generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : '',
        entries: typeof parsed.entries === 'number' ? parsed.entries : 0,
    };
}
export async function saveIndex(cacheDir, index, meta) {
    await writeAtomic(indexPath(cacheDir), JSON.stringify(index));
    await writeAtomic(metaPath(cacheDir), JSON.stringify(meta));
}
export async function writeMeta(cacheDir, meta) {
    await writeAtomic(metaPath(cacheDir), JSON.stringify(meta));
}
export async function loadShard(cacheDir, repo) {
    return readJson(join(entriesDir(cacheDir), shardName(repo)));
}
export async function saveShard(cacheDir, repo, value) {
    await writeAtomic(join(entriesDir(cacheDir), shardName(repo)), JSON.stringify(value));
}
/** 缓存新鲜度（天）；没有缓存时返回 null。 */
export function staleDaysOf(meta, now) {
    if (!meta)
        return null;
    return Math.max(0, Math.floor((now - meta.fetchedAt) / 86_400_000));
}

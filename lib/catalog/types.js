/** 索引的最小镜像类型：与 dsh-plugin-index 的 index.json 保持同构，但不依赖其包。 */
export const VARIANT_TYPES = ['plugin', 'skill', 'mcp', 'preset'];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
export function isVariantType(value) {
    return typeof value === 'string' && VARIANT_TYPES.includes(value);
}
/** 只需要判断“像不像索引”；字段级校验留给消费方，避免一次脏数据让整个缓存不可用。 */
export function isIndexFile(value) {
    if (!isRecord(value))
        return false;
    if (value.schema !== 1)
        return false;
    if (typeof value.generatedAt !== 'string')
        return false;
    return Array.isArray(value.entries);
}
export function variantsOf(entry) {
    return Array.isArray(entry.variants) ? entry.variants : [];
}

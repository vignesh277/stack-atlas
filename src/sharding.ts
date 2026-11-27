export const PRODUCT_COUNT = 256;
export const VIRTUAL_NODES = 4;
export type Placement = "ring" | "modulo" | "range";

export function hash(text: string) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

export const productHash = (key: number) => hash("product-" + key);

export function ringTokens(shards: number, virtualNodes = VIRTUAL_NODES) {
  return Array.from({ length: shards * virtualNodes }, (_, i) => {
    const owner = Math.floor(i / virtualNodes);
    return { owner, token: hash("shard-" + owner + "-v" + (i % virtualNodes)) };
  }).sort((a, b) => a.token - b.token || a.owner - b.owner);
}

export function ringOwner(tokens: ReturnType<typeof ringTokens>, key: number) {
  const value = productHash(key);
  return (tokens.find(({ token }) => token >= value) ?? tokens[0]).owner;
}

export function otherOwner(placement: Exclude<Placement, "ring">, shards: number, key: number) {
  return placement === "modulo"
    ? productHash(key) % shards
    : Math.floor((key * shards) / PRODUCT_COUNT);
}

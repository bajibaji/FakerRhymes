/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const clear_shards: () => void;
export const init_v3: (a: number, b: number, c: number) => number;
export const load_shard: (a: number, b: number, c: number, d: number) => number;
export const query_exact_batch: (a: number, b: number) => [number, number];
export const query_suffix_batch: (a: number, b: number) => [number, number];
export const shard_count: () => number;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __externref_table_alloc: () => number;
export const __externref_drop_slice: (a: number, b: number) => void;
export const __wbindgen_start: () => void;

/* tslint:disable */
/* eslint-disable */

export function clear_shards(): void;

export function init_v3(charset_bytes: Uint8Array | number[], bucket_prefix_len: number): boolean;

export function load_shard(bucket: string, data: Uint8Array | number[]): boolean;

export function query_exact_batch(keys: string[]): string;

export function query_suffix_batch(keys: string[]): string;

export function shard_count(): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly clear_shards: () => void;
    readonly init_v3: (a: number, b: number, c: number) => number;
    readonly load_shard: (a: number, b: number, c: number, d: number) => number;
    readonly query_exact_batch: (a: number, b: number) => [number, number];
    readonly query_suffix_batch: (a: number, b: number) => [number, number];
    readonly shard_count: () => number;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

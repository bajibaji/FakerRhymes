import { describe, expect, it } from 'vitest';
import table from '../js/pinyin_table.json';

const T = table as unknown as Record<string, [string, string[]]>;

describe('预编译拼音表', () => {
  it('覆盖 CJK 常用汉字并保留主读音', () => {
    expect(Object.keys(T).length).toBeGreaterThan(20000);
    expect(T['梦'][0]).toBe('meng4');
    expect(T['想'][0]).toBe('xiang3');
    expect(T['天'][0]).toBe('tian1');
    expect(T['空'][0]).toBe('kong1');
  });

  it('保留多音字候选与顺序（与 pinyin-pro 多读音结果一致）', () => {
    expect(T['空'][1]).toEqual(['kong1', 'kong4', 'kong3']);
    expect(T['行'][1]).toEqual(['xing2', 'hang2', 'hang4', 'heng2']);
    expect(T['通'][1]).toEqual(['tong1', 'tong4']);
    expect(T['重'][1]).toContain('zhong4');
    expect(T['重'][1]).toContain('chong2');
  });

  it('每个条目都包含主读音', () => {
    for (const [primary, readings] of Object.values(T)) {
      expect(readings).toContain(primary);
      expect(primary).toMatch(/^[a-z]+[0-4]?$/);
    }
  });
});

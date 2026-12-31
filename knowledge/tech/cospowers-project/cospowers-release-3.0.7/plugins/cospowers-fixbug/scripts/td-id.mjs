#!/usr/bin/env node
'use strict';
/**
 * TD 号规范化：从自由文本（需求原文或 TD 号本身）中提取 TD 号，输出**裸号**。
 *
 * 用法：node td-id.mjs "<需求原文或TD号>"
 * 示例：node td-id.mjs "解决TD2026101200327 -sop fixbug"   → 2026101200327
 *       node td-id.mjs "2026092900265"                     → 2026092900265
 *       node td-id.mjs "TD 2026101200327"                  → 2026101200327
 *
 * 约定：本脚本是 `{TD号}` 的**唯一权威来源**。fixbug SOP 全程的
 *       `{fixbugRoot}/{TD号}` 目录名一律取本脚本输出的裸号，不得使用
 *       用户输入里的原始字面量（可能带 `TD` 前缀或空格），以保证目录名稳定。
 *
 * 退出码：识别到 → 0（stdout 输出裸号）；未识别到 → 1（stderr 提示）。
 *
 * TD 号格式：定长 13 位 = 年月日 8 位（YYYYMMDD）+ 5 位序号。
 */

function extractTdId(raw) {
  if (typeof raw !== 'string') return null;
  // TD 号为定长 13 位（8 位日期 + 5 位序号）；容忍可选 `TD` 前缀（大小写不敏感）与空白。
  // 左右边界均要求非数字，避免从更长的数字串中截出 13 位
  const m = raw.match(/(?<!\d)(?:TD)?\s*(\d{13})(?!\d)/i);
  return m ? m[1] : null;
}

function main() {
  const raw = process.argv.slice(2).join(' ').trim();
  if (raw === '') {
    console.error('用法: node td-id.mjs "<需求原文或TD号>"');
    process.exit(1);
  }

  const tdId = extractTdId(raw);
  if (!tdId) {
    console.error('未识别到 TD 号（需为定长 13 位数字，可带 TD 前缀）。输入：' + raw);
    process.exit(1);
  }

  process.stdout.write(tdId);
}

main();

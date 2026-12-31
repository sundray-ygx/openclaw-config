#!/usr/bin/env node

// 只消除显示格式，不猜测字段名、状态或业务内容。
export function inlineValue(value) {
  let text = value.trim();
  for (const marker of ["**", "__", "`"]) {
    if (text.startsWith(marker) && text.endsWith(marker) && text.length > marker.length * 2
      && !text.slice(marker.length, -marker.length).includes(marker)) {
      text = text.slice(marker.length, -marker.length).trim();
    }
  }
  return text;
}

export function field(text, name) {
  const key = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const label = `(?:${key}[ \\t]*[:：]|(?<mark>\\*\\*|__|\`)${key}(?:\\k<mark>[ \\t]*[:：]|[ \\t]*[:：]\\k<mark>))`;
  const match = text.match(new RegExp(`^[ \\t]*(?:[-*+][ \\t]+)?${label}[ \\t]*(.+?)[ \\t]*\\r?$`, "im"));
  return match ? inlineValue(match[2]) : undefined;
}

export function tableCells(line) {
  return line.trim().split("|").slice(1, -1).map(inlineValue);
}

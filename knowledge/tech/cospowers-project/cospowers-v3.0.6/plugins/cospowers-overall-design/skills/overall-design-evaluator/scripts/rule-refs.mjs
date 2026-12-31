import { posix, win32 } from "node:path";

const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const absolute = (value) => nonempty(value)
  && (value.startsWith("/") || /^[A-Za-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/.test(value));

export function rulePathKey(value) {
  return /^[A-Za-z]:[\\/]|^\\\\/.test(value)
    ? win32.normalize(value).toLowerCase() : posix.normalize(value);
}

// Rule references are coordinates, not excerpts. This function never reads rule files.
export function validateRuleRefs(refs, { required = false, allowedPaths } = {}) {
  if (!Array.isArray(refs)) return ["ruleRefs 必须是数组；无规则文件依据时用 []"];
  const issues = [];
  if (required && refs.length === 0) issues.push("规则文件 finding 必须提供 ruleRefs");
  const seen = new Set();
  for (const [index, ref] of refs.entries()) {
    if (!ref || typeof ref !== "object" || Array.isArray(ref)
      || Object.keys(ref).some((key) => !["path", "section"].includes(key))
      || !absolute(ref.path) || !nonempty(ref.section)) {
      issues.push(`ruleRefs[${index}] 必须包含规则绝对路径 path 和非空章节 section`);
      continue;
    }
    const key = JSON.stringify([rulePathKey(ref.path), ref.section]);
    if (seen.has(key)) issues.push(`ruleRefs[${index}] 重复引用相同规则位置`);
    seen.add(key);
    if (Array.isArray(allowedPaths) && !allowedPaths.some((value) => absolute(value) && rulePathKey(value) === rulePathKey(ref.path))) {
      issues.push(`ruleRefs[${index}].path 不属于本分区规则输入`);
    }
  }
  return issues;
}

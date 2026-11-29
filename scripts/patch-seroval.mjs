import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function walk(dir, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const path = join(dir, name);
    let st;
    try {
      st = statSync(path);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(path, out);
    else if (name.endsWith(".js")) out.push(path);
  }
  return out;
}

const needle = 'const NEEDS_ESCAPE = /["\\\\\\n\\r\\b\\t\\f<\\u2028\\u2029]/';
const fixed = 'const NEEDS_ESCAPE = /["\\\\\\n\\r\\b\\t\\f<\\u2028\\u2029\\x00]/';
const oldCase = 'case 34: return "\\\\"";';
const newCase = 'case 0: return "\\\\0";\n\t\tcase 34: return "\\\\"";';

const root = join(process.cwd(), "node_modules", "seroval");
let patched = 0;
for (const file of walk(root)) {
  const before = readFileSync(file, "utf8");
  if (!before.includes("function escapeCharCode")) continue;
  let next = before;
  if (next.includes(needle)) next = next.replace(needle, fixed);
  if (!next.includes('case 0: return "\\0"') && next.includes(oldCase)) next = next.replace(oldCase, newCase);
  if (next !== before) {
    writeFileSync(file, next);
    patched += 1;
  }
}
console.log(`[seroval] safari null-escape files: ${patched}`);

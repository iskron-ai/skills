/** Split shell commands without interpreting quoted or escaped operators. */
export function segments(command: string): { text: string; next: string }[] {
  const out: { text: string; next: string }[] = [];
  let start = 0;
  let quote = "";
  const substitutions: { quote: string; depth: number }[] = [];
  for (let i = 0; i < command.length; i++) {
    const c = command[i] ?? "";
    if (quote === "'") {
      if (c === "'") quote = "";
      continue;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "$" && command[i + 1] === "(") {
      out.push({ text: command.slice(start, i).trimStart(), next: "(" });
      substitutions.push({ quote, depth: 0 });
      quote = "";
      i++;
      start = i + 1;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = "";
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    const substitution = substitutions.at(-1);
    if (substitution && c === "(") substitution.depth++;
    if (substitution && c === ")") {
      if (substitution.depth === 0) {
        out.push({ text: command.slice(start, i).trimStart(), next: ")" });
        quote = substitution.quote;
        substitutions.pop();
        start = i + 1;
        continue;
      }
      substitution.depth--;
    }
    if (c === "&" && command[i - 1] === ">" && command[i - 2] !== "\\") continue;
    if (!";&|()\n".includes(c)) continue;
    const next = (c === "&" || c === "|") && command[i + 1] === c ? c + c : c;
    out.push({ text: command.slice(start, i).trimStart(), next });
    i += next.length - 1;
    start = i + 1;
  }
  out.push({ text: command.slice(start).trimStart(), next: "" });
  return out;
}

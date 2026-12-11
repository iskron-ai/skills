/** Split shell commands without interpreting quoted or escaped operators. */
export function segments(command: string): { text: string; next: string }[] {
  const out: { text: string; next: string }[] = [];
  let start = 0;
  let quote = "";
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
    if (quote === '"') {
      if (c === '"') quote = "";
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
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

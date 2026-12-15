export interface FlowDiagnostic {
  line: number;
  message: string;
  severity: "error";
}

export interface FlowRunResult {
  output: string[];
  diagnostics: FlowDiagnostic[];
}

export class FlowError extends Error {
  line: number;
  flowMessage: string;

  constructor(line: number, message: string) {
    super(`Error line ${line} ... ${message}`);
    this.name = "FlowError";
    this.line = line;
    this.flowMessage = message;
  }
}

class BreakSignal extends Error {
  constructor() {
    super("Break");
  }
}

class ContinueSignal extends Error {
  constructor() {
    super("Continue");
  }
}

class ReturnSignal extends Error {
  value: unknown;
  constructor(value: unknown) {
    super("Return");
    this.value = value;
  }
}

export class PrivateBox {
  encrypted: string;

  constructor(encrypted: string) {
    this.encrypted = encrypted;
  }

  static encrypt(plainText: string): PrivateBox {
    let encoded: string;
    if (typeof btoa === "function") {
      const bytes = new TextEncoder().encode(plainText);
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      encoded = btoa(bin);
    } else {
      encoded = Buffer.from(plainText, "utf-8").toString("base64");
    }
    return new PrivateBox(`ENC[${encoded}]`);
  }

  decrypt(): string {
    const inner = this.encrypted.slice(4, -1);
    if (typeof atob === "function") {
      const bin = atob(inner);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(inner, "base64").toString("utf-8");
  }
}

export class FlowList {
  elemType: "Str" | "Int" | "Float" | "Bool";
  items: unknown[];

  constructor(elemType: "Str" | "Int" | "Float" | "Bool", items: unknown[] = []) {
    this.elemType = elemType;
    this.items = items;
  }
}

interface FlowFunction {
  name: string;
  params: Array<[string, string]>;
  body: Array<{ line: number; text: string }>;
  startLine: number;
}

interface VarEntry {
  vtype: string;
  scope: "public" | "local" | "private";
  value: unknown;
}

export interface HostCallbacks {
  onSay?: (text: string) => void;
  onAsk?: (prompt: string) => string;
  onImport?: (moduleName: string) => string | undefined;
  onReadText?: (path: string) => string | undefined;
  onWriteText?: (path: string, content: string) => void;
  onStep?: (line: number, statement: string) => void;
}

export interface FlowRuntimeOptions {
  maxSteps?: number;
  maxLoopIterations?: number;
}

export function stripFlowComments(source: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  let inComment = false;
  let commentStartLine = 0;
  let inQuotes = false;

  const lines = source.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const buf: string[] = [];
    let i = 0;
    const n = rawLine.length;

    while (i < n) {
      const ch = rawLine[i];
      if (inComment) {
        if (ch === "/" && i + 1 < n && rawLine[i + 1] === "/") {
          inComment = false;
          i += 2;
          continue;
        }
        i += 1;
        continue;
      }

      if (ch === '"') {
        inQuotes = !inQuotes;
        buf.push(ch);
        i += 1;
        continue;
      }

      if (!inQuotes && ch === "/" && i + 1 < n && rawLine[i + 1] === "/") {
        inComment = true;
        commentStartLine = lineNum;
        i += 2;
        continue;
      }

      buf.push(ch);
      i += 1;
    }

    out.push({ line: lineNum, text: buf.join("").trimEnd() });
  }

  if (inComment) {
    throw new FlowError(commentStartLine, "comment not closed");
  }

  return out;
}

export class FlowInterpreter {
  private publicVars = new Map<string, VarEntry>();
  private localStack: Array<Map<string, VarEntry>> = [];
  private functions = new Map<string, FlowFunction>();
  private output: string[] = [];
  private host: HostCallbacks;
  private options: Required<FlowRuntimeOptions>;
  private steps = 0;
  private importedModules = new Set<string>();
  private importingModules = new Set<string>();

  constructor(host: HostCallbacks = {}, options: FlowRuntimeOptions = {}) {
    this.host = host;
    this.options = { maxSteps: Math.max(100, options.maxSteps ?? 100_000), maxLoopIterations: Math.max(1, options.maxLoopIterations ?? 10_000) };
  }

  private tick(line: number): void {
    this.steps++;
    if (this.steps > this.options.maxSteps) throw new FlowError(line, "execution limit exceeded (" + this.options.maxSteps + " steps)");
  }

  private inferType(value: unknown): "Int" | "Float" | "Str" | "Bool" {
    if (typeof value === "boolean") return "Bool";
    if (typeof value === "number") return Number.isInteger(value) ? "Int" : "Float";
    return "Str";
  }

  private currentLocals(): Map<string, VarEntry> | null {
    return this.localStack.length > 0 ? this.localStack[this.localStack.length - 1] : null;
  }

  private getVar(name: string, line: number): VarEntry {
    const locals = this.currentLocals();
    if (locals && locals.has(name)) {
      return locals.get(name)!;
    }
    if (this.publicVars.has(name)) {
      return this.publicVars.get(name)!;
    }
    throw new FlowError(line, `unknown variable '${name}'`);
  }

  private setVar(
    name: string,
    vtype: string,
    value: unknown,
    scope: "public" | "local" | "private",
    line: number
  ): void {
    const entry: VarEntry = { vtype, scope, value };
    if (scope === "local") {
      const locals = this.currentLocals();
      if (!locals) {
        this.publicVars.set(name, entry);
      } else {
        locals.set(name, entry);
      }
    } else {
      this.publicVars.set(name, entry);
    }
    void line;
  }

  private coerceValue(rawVal: unknown, targetType: string, line: number): unknown {
    if (targetType === "Int") {
      if (typeof rawVal === "boolean") throw new FlowError(line, "type mismatch");
      if (typeof rawVal === "number" && Number.isInteger(rawVal)) return rawVal;
      if (typeof rawVal === "number") return Math.trunc(rawVal);
      if (typeof rawVal === "string") {
        const s = rawVal.trim();
        if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
      }
      throw new FlowError(line, "type mismatch");
    }

    if (targetType === "Float") {
      if (typeof rawVal === "boolean") throw new FlowError(line, "type mismatch");
      if (typeof rawVal === "number") return rawVal;
      if (typeof rawVal === "string") {
        const s = rawVal.trim();
        if (/^[+-]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
      }
      throw new FlowError(line, "type mismatch");
    }

    if (targetType === "Bool") {
      if (typeof rawVal === "boolean") return rawVal;
      if (typeof rawVal === "string") {
        const low = rawVal.trim().toLowerCase();
        if (low === "true") return true;
        if (low === "false") return false;
      }
      throw new FlowError(line, "type mismatch");
    }

    if (targetType === "Str") {
      if (rawVal instanceof PrivateBox) return rawVal.encrypted;
      if (typeof rawVal === "boolean") return rawVal ? "true" : "false";
      return String(rawVal);
    }

    throw new FlowError(line, `unknown type '${targetType}'`);
  }

  private displayValue(val: unknown, line: number): string {
    if (val instanceof PrivateBox) return val.encrypted;
    if (typeof val === "boolean") return val ? "true" : "false";
    if (val instanceof FlowList) {
      return "[" + val.items.map((x) => this.displayValue(x, line)).join(", ") + "]";
    }
    return String(val);
  }

  private splitTopLevel(expr: string, sep: string): string[] {
    const parts: string[] = [];
    let depthParen = 0;
    let depthBracket = 0;
    let inQuotes = false;
    let start = 0;
    let i = 0;

    while (i < expr.length) {
      const ch = expr[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === "(") depthParen++;
        else if (ch === ")") depthParen--;
        else if (ch === "[") depthBracket++;
        else if (ch === "]") depthBracket--;
        else if (depthParen === 0 && depthBracket === 0 && expr.startsWith(sep, i)) {
          parts.push(expr.slice(start, i).trim());
          i += sep.length;
          start = i;
          continue;
        }
      }
      i++;
    }
    parts.push(expr.slice(start).trim());
    return parts;
  }

  private evalExpr(expr: string, line: number, bareStrMode = false): unknown {
    const s = expr.trim();
    if (!s) {
      throw new FlowError(line, "empty expression");
    }

    if (s.startsWith("(") && s.endsWith(")")) {
      let depth = 0;
      let inQ = false;
      let matched = true;
      for (let idx = 0; idx < s.length; idx++) {
        const c = s[idx];
        if (c === '"') inQ = !inQ;
        else if (!inQ) {
          if (c === "(") depth++;
          else if (c === ")") {
            depth--;
            if (depth === 0 && idx < s.length - 1) {
              matched = false;
              break;
            }
          }
        }
      }
      if (matched && depth === 0) {
        return this.evalExpr(s.slice(1, -1).trim(), line, bareStrMode);
      }
    }

    for (const op of ["||", "&&"] as const) {
      const parts = this.splitTopLevel(s, op);
      if (parts.length > 1) {
        if (op === "&&") {
          let res = true;
          for (const p of parts) {
            const val = this.evalExpr(p, line);
            if (typeof val !== "boolean") throw new FlowError(line, "type mismatch");
            res = res && val;
          }
          return res;
        } else {
          let res = false;
          for (const p of parts) {
            const val = this.evalExpr(p, line);
            if (typeof val !== "boolean") throw new FlowError(line, "type mismatch");
            res = res || val;
          }
          return res;
        }
      }
    }

    if (s.startsWith("!") && !s.startsWith("!=")) {
      const innerVal = this.evalExpr(s.slice(1), line);
      if (typeof innerVal !== "boolean") throw new FlowError(line, "type mismatch");
      return !innerVal;
    }

    for (const op of ["==", "!=", ">=", "<=", ">", "<"] as const) {
      const parts = this.splitTopLevel(s, op);
      if (parts.length === 2) {
        const left = this.evalExpr(parts[0], line);
        const right = this.evalExpr(parts[1], line);
        if (op === "==") return left === right;
        if (op === "!=") return left !== right;
        if (typeof left === "number" && typeof right === "number") {
          if (op === ">") return left > right;
          if (op === "<") return left < right;
          if (op === ">=") return left >= right;
          if (op === "<=") return left <= right;
        }
        throw new FlowError(line, "type mismatch");
      }
    }

    const plusParts = this.splitTopLevel(s, "+");
    if (plusParts.length > 1) {
      const vals = plusParts.map((p) => this.evalExpr(p, line));
      if (vals.some((v) => typeof v === "string" || v instanceof PrivateBox)) {
        return vals.map((v) => this.displayValue(v, line)).join("");
      }
      if (vals.every((v) => typeof v === "number")) {
        return (vals as number[]).reduce((acc, v) => acc + v, 0);
      }
      throw new FlowError(line, "type mismatch");
    }

    const minusParts = this.splitTopLevel(s, "-");
    if (minusParts.length > 1 && minusParts[0] !== "") {
      const vals = minusParts.map((p) => this.evalExpr(p, line));
      if (vals.every((v) => typeof v === "number")) {
        return (vals as number[]).slice(1).reduce((acc, v) => acc - v, vals[0] as number);
      }
      throw new FlowError(line, "type mismatch");
    }

    for (const op of ["*", "/", "%"] as const) {
      const parts = this.splitTopLevel(s, op);
      if (parts.length > 1) {
        const vals = parts.map((p) => this.evalExpr(p, line));
        if (!vals.every((v) => typeof v === "number")) {
          throw new FlowError(line, "type mismatch");
        }
        let acc = vals[0] as number;
        for (const v of vals.slice(1) as number[]) {
          if (op === "*") acc *= v;
          else if (op === "/") {
            if (v === 0) throw new FlowError(line, "division by zero");
            acc /= v;
          } else if (op === "%") {
            if (v === 0) throw new FlowError(line, "modulo by zero");
            acc %= v;
          }
        }
        return acc;
      }
    }

    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
      return s.slice(1, -1);
    }

    if (s === "true") return true;
    if (s === "false") return false;

    if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
    if (/^[+-]?\d+\.\d+$/.test(s)) return parseFloat(s);

    const callMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/);
    if (callMatch) {
      const fname = callMatch[1];
      const rawArgs = callMatch[2].trim();
      const argExprs = rawArgs ? this.splitTopLevel(rawArgs, ",").map((a) => a.trim()) : [];
      return this.callFunction(fname, argExprs, line);
    }

    const idxMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]$/);
    if (idxMatch) {
      const lname = idxMatch[1];
      const idxVal = this.evalExpr(idxMatch[2], line);
      if (typeof idxVal !== "number" || !Number.isInteger(idxVal)) {
        throw new FlowError(line, "type mismatch");
      }
      const entry = this.getVar(lname, line);
      if (!(entry.value instanceof FlowList)) {
        throw new FlowError(line, "type mismatch");
      }
      if (idxVal < 0 || idxVal >= entry.value.items.length) {
        throw new FlowError(line, "index out of range");
      }
      return entry.value.items[idxVal];
    }

    const lenMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\.length$/);
    if (lenMatch) {
      const entry = this.getVar(lenMatch[1], line);
      if (!(entry.value instanceof FlowList)) {
        throw new FlowError(line, "type mismatch");
      }
      return entry.value.items.length;
    }

    const methMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\.(add|remove|contains)\((.+)\)$/);
    if (methMatch) {
      const [, lname, method, argRaw] = methMatch;
      const entry = this.getVar(lname, line);
      if (!(entry.value instanceof FlowList)) {
        throw new FlowError(line, "type mismatch");
      }
      const flist = entry.value;
      const itemVal = this.evalExpr(argRaw.trim(), line, flist.elemType === "Str");
      const coerced = this.coerceValue(itemVal, flist.elemType, line);
      if (method === "add") {
        flist.items.push(coerced);
        return coerced;
      }
      if (method === "remove") {
        const idx = flist.items.indexOf(coerced);
        if (idx === -1) throw new FlowError(line, "item not found in list");
        flist.items.splice(idx, 1);
        return coerced;
      }
      if (method === "contains") {
        return flist.items.includes(coerced);
      }
    }

    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) {
      if (bareStrMode) return s;
      return this.getVar(s, line).value;
    }

    if (bareStrMode) return s;

    throw new FlowError(line, `unknown expression '${s}'`);
  }

  private callFunction(fname: string, argExprs: string[], line: number): unknown {
    if (fname === "Say") {
      if (argExprs.length !== 1) throw new FlowError(line, "Say expects 1 argument");
      const val = this.evalExpr(argExprs[0], line);
      const text = this.displayValue(val, line);
      this.output.push(text);
      this.host.onSay?.(text);
      return null;
    }

    if (fname === "Ask") {
      if (argExprs.length !== 1) throw new FlowError(line, "Ask expects 1 argument");
      const promptStr = this.displayValue(this.evalExpr(argExprs[0], line), line);
      return this.host.onAsk ? this.host.onAsk(promptStr) : "";
    }

    if (fname === "ToInt") {
      if (argExprs.length !== 1) throw new FlowError(line, "ToInt expects 1 argument");
      return this.coerceValue(this.evalExpr(argExprs[0], line), "Int", line);
    }

    if (fname === "ToFloat") {
      if (argExprs.length !== 1) throw new FlowError(line, "ToFloat expects 1 argument");
      return this.coerceValue(this.evalExpr(argExprs[0], line), "Float", line);
    }

    if (fname === "ToStr") {
      if (argExprs.length !== 1) throw new FlowError(line, "ToStr expects 1 argument");
      return this.coerceValue(this.evalExpr(argExprs[0], line), "Str", line);
    }

    if (fname === "Reveal") {
      if (argExprs.length !== 1) throw new FlowError(line, "Reveal expects 1 argument");
      const val = this.evalExpr(argExprs[0], line);
      return val instanceof PrivateBox ? val.decrypt() : val;
    }

    if (fname === "Len") {
      if (argExprs.length !== 1) throw new FlowError(line, "Len expects 1 argument");
      const value = this.evalExpr(argExprs[0], line);
      if (typeof value === "string") return value.length;
      if (value instanceof FlowList) return value.items.length;
      throw new FlowError(line, "Len expects text or a list");
    }

    if (fname === "ReadText") {
      if (argExprs.length !== 1) throw new FlowError(line, "ReadText expects 1 argument");
      if (!this.host.onReadText) throw new FlowError(line, "file reading is not enabled by this host");
      const path = this.displayValue(this.evalExpr(argExprs[0], line), line);
      const value = this.host.onReadText(path);
      if (value === undefined) throw new FlowError(line, "file not found: " + path);
      return value;
    }

    if (fname === "WriteText") {
      if (argExprs.length !== 2) throw new FlowError(line, "WriteText expects 2 arguments");
      if (!this.host.onWriteText) throw new FlowError(line, "file writing is not enabled by this host");
      const path = this.displayValue(this.evalExpr(argExprs[0], line), line);
      const content = this.displayValue(this.evalExpr(argExprs[1], line), line);
      this.host.onWriteText(path, content);
      return true;
    }

    if (fname === "ToBool") {
      if (argExprs.length !== 1) throw new FlowError(line, "ToBool expects 1 argument");
      return this.coerceValue(this.evalExpr(argExprs[0], line), "Bool", line);
    }

    const mathFns: Record<string, (values: number[]) => number> = {
      Abs: (v) => Math.abs(v[0]),
      Floor: (v) => Math.floor(v[0]),
      Ceil: (v) => Math.ceil(v[0]),
      Round: (v) => Math.round(v[0]),
      Sqrt: (v) => Math.sqrt(v[0]),
      Min: (v) => Math.min(...v),
      Max: (v) => Math.max(...v),
    };
    if (mathFns[fname]) {
      const values = argExprs.map((arg) => this.evalExpr(arg, line));
      const unary = !["Min", "Max"].includes(fname);
      if ((unary && values.length !== 1) || (!unary && values.length < 1) || !values.every((v) => typeof v === "number")) {
        throw new FlowError(line, fname + " expects " + (unary ? "one number" : "one or more numbers"));
      }
      const result = mathFns[fname](values as number[]);
      if (!Number.isFinite(result)) throw new FlowError(line, fname + " produced a non-finite result");
      return result;
    }

    const fn = this.functions.get(fname);
    if (!fn) {
      throw new FlowError(line, `unknown function '${fname}'`);
    }
    if (argExprs.length !== fn.params.length) {
      throw new FlowError(line, `function '${fname}' expects ${fn.params.length} arguments`);
    }

    if (this.localStack.length >= 128) throw new FlowError(line, "maximum function call depth exceeded");

    const bound: Array<[string, string, unknown]> = [];
    for (let i = 0; i < fn.params.length; i++) {
      const [ptype, pname] = fn.params[i];
      let raw: unknown;
      try { raw = this.evalExpr(argExprs[i], line); }
      catch (error) { if (ptype !== "Str") throw error; raw = this.evalExpr(argExprs[i], line, true); }
      bound.push([pname, ptype, this.coerceValue(raw, ptype, line)]);
    }

    this.localStack.push(new Map());
    try {
      for (const [pname, ptype, pval] of bound) {
        this.setVar(pname, ptype, pval, "local", line);
      }
      this.execLines(fn.body);
    } catch (err) {
      if (err instanceof ReturnSignal) return err.value;
      throw err;
    } finally {
      this.localStack.pop();
    }
    return null;
  }

  private collectBraceBlock(
    lines: Array<{ line: number; text: string }>,
    startIdx: number
  ): { inner: Array<{ line: number; text: string }>; nextIdx: number } {
    const openLineNum = lines[startIdx].line;
    let depth = 0;
    const inner: Array<{ line: number; text: string }> = [];
    let i = startIdx;

    while (i < lines.length) {
      const { line: lnum, text } = lines[i];
      const s = text.trim();
      if (!s) {
        if (depth > 0) inner.push({ line: lnum, text });
        i++;
        continue;
      }

      if (i === startIdx) {
        if (!s.endsWith("{")) throw new FlowError(lnum, "expected '{'");
        depth += (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
        i++;
        continue;
      }

      if (depth === 1 && s === "}") {
        return { inner, nextIdx: i + 1 };
      }

      depth += (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
      if (depth < 0) throw new FlowError(lnum, "unexpected '}'");
      inner.push({ line: lnum, text });
      i++;
    }

    throw new FlowError(openLineNum, "missing '}'");
  }

  private importModule(moduleName: string, line: number): void {
    if (this.importedModules.has(moduleName)) return;
    if (this.importingModules.has(moduleName)) throw new FlowError(line, "circular import: " + moduleName);
    if (!this.host.onImport) throw new FlowError(line, "module imports are not enabled by this host");
    const source = this.host.onImport(moduleName);
    if (source === undefined) throw new FlowError(line, "module not found: " + moduleName);
    this.importingModules.add(moduleName);
    try {
      this.execLines(stripFlowComments(source));
      this.importedModules.add(moduleName);
    } finally {
      this.importingModules.delete(moduleName);
    }
  }

  private execLines(lines: Array<{ line: number; text: string }>): void {
    let i = 0;
    while (i < lines.length) {
      const { line: lnum, text: raw } = lines[i];
      this.tick(lnum);
      const s = raw.trim();
      if (!s) {
        i++;
        continue;
      }
      this.host.onStep?.(lnum, s);

      const importMatch = s.match(/^Import\s+"([^"]+)"$/);
      if (importMatch) {
        this.importModule(importMatch[1], lnum);
        i++;
        continue;
      }

      const funcMatch = s.match(/^Func\s+([A-Za-z_][A-Za-z0-9_]*)(?:\((.*)\))?\s*\{$/);
      if (funcMatch) {
        const fname = funcMatch[1];
        const rawParams = (funcMatch[2] || "").trim();
        const params: Array<[string, string]> = [];
        if (rawParams) {
          for (const p of rawParams.split(",")) {
            const toks = p.trim().split(/\s+/);
            if (toks.length !== 2) throw new FlowError(lnum, "invalid parameter syntax");
            const paramType = toks[0][0].toUpperCase() + toks[0].slice(1).toLowerCase();
            if (!["Int", "Float", "Str", "Bool"].includes(paramType)) throw new FlowError(lnum, "unknown parameter type '" + toks[0] + "'");
            params.push([paramType, toks[1]]);
          }
        }
        const { inner, nextIdx } = this.collectBraceBlock(lines, i);
        this.functions.set(fname, { name: fname, params, body: inner, startLine: lnum });
        i = nextIdx;
        continue;
      }

      if (/^If\s+.+\s*\{$/.test(s)) {
        const branches: Array<{
          cond: string | null;
          body: Array<{ line: number; text: string }>;
          bLine: number;
        }> = [];
        let curr = i;
        while (curr < lines.length) {
          const { line: clnum, text: cs } = lines[curr];
          const csStrip = cs.trim();
          const mIf = csStrip.match(/^If\s+(.+?)\s*\{$/);
          const mElif = csStrip.match(/^Else\s+If\s+(.+?)\s*\{$/);
          const mElse = /^Else\s*\{$/.test(csStrip);

          let cond: string | null = null;
          if (curr === i && mIf) cond = mIf[1];
          else if (curr > i && mElif) cond = mElif[1];
          else if (curr > i && mElse) cond = null;
          else break;

          const { inner, nextIdx } = this.collectBraceBlock(lines, curr);
          branches.push({ cond, body: inner, bLine: clnum });
          curr = nextIdx;
        }

        for (const br of branches) {
          if (br.cond === null) {
            this.execLines(br.body);
            break;
          }
          const res = this.evalExpr(br.cond, br.bLine);
          if (typeof res !== "boolean") throw new FlowError(br.bLine, "type mismatch");
          if (res) {
            this.execLines(br.body);
            break;
          }
        }
        i = curr;
        continue;
      }

      const repMatch = s.match(/^Repeat\s+(.+?)\s*\{$/);
      if (repMatch) {
        const countVal = this.evalExpr(repMatch[1], lnum);
        if (typeof countVal !== "number" || !Number.isInteger(countVal)) {
          throw new FlowError(lnum, "type mismatch");
        }
        const { inner, nextIdx } = this.collectBraceBlock(lines, i);
        if (countVal > this.options.maxLoopIterations) throw new FlowError(lnum, "loop limit exceeded (" + this.options.maxLoopIterations + " iterations)");
        for (let r = 0; r < Math.max(0, countVal); r++) {
          this.tick(lnum);
          try {
            this.execLines(inner);
          } catch (err) {
            if (err instanceof ContinueSignal) continue;
            if (err instanceof BreakSignal) break;
            throw err;
          }
        }
        i = nextIdx;
        continue;
      }

      const whileMatch = s.match(/^While\s+(.+?)\s*\{$/);
      if (whileMatch) {
        const condExpr = whileMatch[1];
        const { inner, nextIdx } = this.collectBraceBlock(lines, i);
        let iterations = 0;
        while (true) {
          this.tick(lnum);
          iterations++;
          if (iterations > this.options.maxLoopIterations) throw new FlowError(lnum, "loop limit exceeded (" + this.options.maxLoopIterations + " iterations)");
          const cVal = this.evalExpr(condExpr, lnum);
          if (typeof cVal !== "boolean") throw new FlowError(lnum, "type mismatch");
          if (!cVal) break;
          try {
            this.execLines(inner);
          } catch (err) {
            if (err instanceof ContinueSignal) continue;
            if (err instanceof BreakSignal) break;
            throw err;
          }
        }
        i = nextIdx;
        continue;
      }

      const forMatch = s.match(/^For\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{$/);
      if (forMatch) {
        const [, itemVar, listVar] = forMatch;
        const entry = this.getVar(listVar, lnum);
        if (!(entry.value instanceof FlowList)) throw new FlowError(lnum, "type mismatch");
        const flist = entry.value;
        const { inner, nextIdx } = this.collectBraceBlock(lines, i);
        if (flist.items.length > this.options.maxLoopIterations) throw new FlowError(lnum, "loop limit exceeded (" + this.options.maxLoopIterations + " iterations)");
        for (const elem of flist.items) {
          this.tick(lnum);
          this.setVar(itemVar, flist.elemType, elem, "public", lnum);
          try {
            this.execLines(inner);
          } catch (err) {
            if (err instanceof ContinueSignal) continue;
            if (err instanceof BreakSignal) break;
            throw err;
          }
        }
        i = nextIdx;
        continue;
      }

      if (/^Try\s*\{$/.test(s)) {
        const { inner: tryBody, nextIdx: afterTry } = this.collectBraceBlock(lines, i);
        if (afterTry >= lines.length) throw new FlowError(lnum, "missing Catch block");
        const { line: catchLine, text: catchText } = lines[afterTry];
        const catchMatch = catchText.trim().match(/^Catch\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{$/);
        if (!catchMatch) throw new FlowError(catchLine, "expected Catch block");
        const errName = catchMatch[1];
        const { inner: catchBody, nextIdx: afterCatch } = this.collectBraceBlock(lines, afterTry);
        try {
          this.execLines(tryBody);
        } catch (err) {
          if (err instanceof FlowError) {
            this.setVar(errName, "Str", err.message, "public", catchLine);
            this.execLines(catchBody);
          } else {
            throw err;
          }
        }
        i = afterCatch;
        continue;
      }

      this.execSimpleStatement(s, lnum);
      i++;
    }
  }

  private execSimpleStatement(s: string, lnum: number): void {
    if (s === "Break") throw new BreakSignal();
    if (s === "Continue") throw new ContinueSignal();

    if (s.startsWith("Return")) {
      const rest = s.slice("Return".length).trim();
      const val = rest ? this.evalExpr(rest, lnum) : null;
      throw new ReturnSignal(val);
    }

    const listMatch = s.match(/^list\s+(str|int|float|bool)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\[(.*)\]$/);
    if (listMatch) {
      const [, elemKw, lname, rawItems] = listMatch;
      const map: Record<string, "Str" | "Int" | "Float" | "Bool"> = {
        str: "Str",
        int: "Int",
        float: "Float",
        bool: "Bool",
      };
      const elemType = map[elemKw];
      const items: unknown[] = [];
      if (rawItems.trim()) {
        for (const chunk of this.splitTopLevel(rawItems.trim(), ",")) {
          if (!chunk) continue;
          const v = this.evalExpr(chunk, lnum, elemType === "Str");
          items.push(this.coerceValue(v, elemType, lnum));
        }
      }
      this.setVar(lname, `list ${elemKw}`, new FlowList(elemType, items), "public", lnum);
      return;
    }

    const varMatch = s.match(
      /^(?:(Local|Private)\s+)?(Int|Float|Str|Bool)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i
    );
    if (varMatch) {
      const [, modRaw, rawType, vname, rhs] = varMatch;
      const typeRaw = rawType[0].toUpperCase() + rawType.slice(1).toLowerCase();
      const validTypes = new Set(["Int", "Float", "Str", "Bool"]);
      if (!validTypes.has(typeRaw)) throw new FlowError(lnum, "unknown type '" + rawType + "'");
      let scope: "public" | "local" | "private" = "public";
      if (modRaw !== undefined) {
        const modifier = modRaw[0].toUpperCase() + modRaw.slice(1).toLowerCase();
        if (modifier !== "Local" && modifier !== "Private") throw new FlowError(lnum, "unknown modifier '" + modRaw + "'");
        scope = modifier.toLowerCase() as "local" | "private";
      }
      let val: unknown;
      try { val = this.evalExpr(rhs.trim(), lnum); }
      catch (error) { if (typeRaw !== "Str") throw error; val = this.evalExpr(rhs.trim(), lnum, true); }
      let coerced = this.coerceValue(val, typeRaw, lnum);
      if (scope === "private") {
        coerced = PrivateBox.encrypt(String(coerced));
      }
      this.setVar(vname, typeRaw, coerced, scope, lnum);
      return;
    }

    const setIdxMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]\s*=\s*(.+)$/);
    if (setIdxMatch) {
      const [, lname, idxExpr, rhsExpr] = setIdxMatch;
      const entry = this.getVar(lname, lnum);
      if (!(entry.value instanceof FlowList)) throw new FlowError(lnum, "type mismatch");
      const flist = entry.value;
      const idxVal = this.evalExpr(idxExpr, lnum);
      if (typeof idxVal !== "number" || !Number.isInteger(idxVal)) {
        throw new FlowError(lnum, "type mismatch");
      }
      if (idxVal < 0 || idxVal >= flist.items.length) {
        throw new FlowError(lnum, "index out of range");
      }
      const rhsVal = this.evalExpr(rhsExpr.trim(), lnum, flist.elemType === "Str");
      flist.items[idxVal] = this.coerceValue(rhsVal, flist.elemType, lnum);
      return;
    }

    const assignMatch = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
    if (assignMatch) {
      const [, name, rhs] = assignMatch;
      const locals = this.currentLocals();
      const existing = locals?.get(name) ?? this.publicVars.get(name);
      let value: unknown;
      try { value = this.evalExpr(rhs, lnum); }
      catch (error) {
        if (existing && existing.vtype !== "Str") throw error;
        value = this.evalExpr(rhs, lnum, true);
      }
      const type = existing?.vtype ?? this.inferType(value);
      const coerced = this.coerceValue(value, type, lnum);
      if (existing) existing.value = coerced;
      else this.setVar(name, type, coerced, locals ? "local" : "public", lnum);
      return;
    }
    this.evalExpr(s, lnum);
  }

  run(source: string): FlowRunResult {
    this.publicVars.clear();
    this.localStack = [];
    this.functions.clear();
    this.importedModules.clear();
    this.importingModules.clear();
    this.output = [];
    this.steps = 0;

    try {
      const cleanLines = stripFlowComments(source);
      this.execLines(cleanLines);
      return { output: this.output, diagnostics: [] };
    } catch (err) {
      if (err instanceof FlowError) {
        return { output: this.output, diagnostics: [{ line: err.line, message: err.flowMessage, severity: "error" }] };
      }
      if (err instanceof ReturnSignal || err instanceof BreakSignal || err instanceof ContinueSignal) {
        const message = err instanceof ReturnSignal ? "Return outside a function" : err.message + " outside a loop";
        return { output: this.output, diagnostics: [{ line: 1, message, severity: "error" }] };
      }
      throw err;
    }
  }
}

export function runFlow(source: string, host: HostCallbacks = {}, options: FlowRuntimeOptions = {}): FlowRunResult {
  return new FlowInterpreter(host, options).run(source);
}

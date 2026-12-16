export type SafeCodeMode = 'script' | 'keyframes';

export interface AnimationCodeEvalInput {
  t: number; // local elapsed seconds
  dur: number; // active duration seconds
  p: number; // normalized progress 0..1
  inP: number; // entrance progress 0..1
  outP: number; // exit progress 0..1
  baseOpacity: number;
}

export interface AnimationCodeEvalOutput {
  opacity: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  offsetXFraction: number;
  offsetYFraction: number;
  rotationDeg: number;
  skewXDeg: number;
  blurPxAt1080: number;
  letterSpacingPxAt1080: number;
  revealProgress?: number;
  clipRevealFraction?: number;
  glowStrength: number;
}

export interface AnimationCodeValidationResult {
  valid: boolean;
  error?: string;
  line?: number;
  statementCount: number;
}

export interface AnimationCodeSnippet {
  id: string;
  title: string;
  mode: SafeCodeMode;
  description: string;
  code: string;
}

export const ANIMATION_CODE_SNIPPETS: AnimationCodeSnippet[] = [
  {
    id: 'snippet_spring_pop',
    title: 'Spring Pop & Glow',
    mode: 'script',
    description: 'Nảy đàn hồi nhẹ kèm ánh sáng nổi bật khi chữ xuất hiện.',
    code: `// Biến có sẵn: p (0..1), inP (vào 0..1), outP (ra 0..1), t, dur
s = spring(inP)
opacity = easeOut(inP) * (1 - outP)
scale = 0.72 + 0.28 * s
offsetY = (1 - easeOut(inP)) * 0.03
glow = max(0, 1 - abs(inP - 0.55) * 2.5) * 0.7`,
  },
  {
    id: 'snippet_3d_tilt',
    title: '3D Tilt & Skew Slide',
    mode: 'script',
    description: 'Lướt nghiêng tốc độ cao rồi hãm phanh cân bằng.',
    code: `e = easeOut(inP)
opacity = min(1, e * 1.3) * (1 - outP)
offsetX = (1 - e) * -0.09
skewX = (1 - e) * -18
rotate = (1 - e) * -4
scale = 0.96 + 0.04 * e`,
  },
  {
    id: 'snippet_wipe_blur',
    title: 'Curtain Wipe + Blur',
    mode: 'script',
    description: 'Quét rèm mở ngang từ trái qua phải kết hợp lấy nét.',
    code: `e = easeInOut(inP)
opacity = min(1, e * 1.4) * (1 - outP)
clip = e
blur = (1 - e) * 10
spacing = (1 - e) * 14`,
  },
  {
    id: 'snippet_typewriter_glow',
    title: 'Typewriter + Pulse',
    mode: 'script',
    description: 'Gõ từng ký tự có dấu tiếng Việt kèm nhịp sáng nhẹ.',
    code: `opacity = (1 - outP)
reveal = inP
glow = (0.3 + 0.4 * sin(t * 5)) * (1 - outP)
scale = 1 + 0.015 * sin(t * 3)`,
  },
  {
    id: 'snippet_css_keyframes',
    title: 'CSS @keyframes Bounce',
    mode: 'keyframes',
    description: 'Viết theo cú pháp CSS @keyframes quen thuộc.',
    code: `@keyframes titleBounce {
  0% {
    opacity: 0;
    transform: translateY(28px) scale(0.84) rotate(-3deg);
    filter: blur(8px);
    letter-spacing: 12px;
  }
  28% {
    opacity: 1;
    transform: translateY(-4px) scale(1.04) rotate(1deg);
    filter: blur(0px);
    letter-spacing: 1px;
  }
  42% {
    opacity: 1;
    transform: translateY(0px) scale(1) rotate(0deg);
    letter-spacing: 0px;
  }
  85% {
    opacity: 1;
    transform: translateY(0px) scale(1);
  }
  100% {
    opacity: 0;
    transform: translateY(-10px) scale(0.96);
    filter: blur(4px);
  }
}`,
  },
  {
    id: 'snippet_css_wipe',
    title: 'CSS @keyframes Wipe',
    mode: 'keyframes',
    description: 'Mở chữ bằng clip-path kết hợp trượt ngang.',
    code: `@keyframes curtainReveal {
  0% {
    opacity: 0.2;
    clip-path: inset(0 100% 0 0);
    transform: translateX(-18px);
  }
  30% {
    opacity: 1;
    clip-path: inset(0 0% 0 0);
    transform: translateX(0px);
  }
  85% {
    opacity: 1;
    clip-path: inset(0 0% 0 0);
  }
  100% {
    opacity: 0;
    transform: translateY(-12px);
  }
}`,
  },
];

// ---------- Built-in Helper Math Functions ----------

function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function easeInFn(x: number): number {
  const c = clampNum(x, 0, 1);
  return c * c * c;
}

function easeOutFn(x: number): number {
  const c = clampNum(x, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutFn(x: number): number {
  const c = clampNum(x, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBackFn(x: number): number {
  const c = clampNum(x, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function springFn(x: number): number {
  const c = clampNum(x, 0, 1);
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  return 1 - Math.exp(-6.2 * c) * Math.cos(c * Math.PI * 3.4);
}

function smoothstepFn(e0: number, e1: number, x: number): number {
  const span = e1 - e0;
  if (Math.abs(span) < 1e-6) return x >= e1 ? 1 : 0;
  const u = clampNum((x - e0) / span, 0, 1);
  return u * u * (3 - 2 * u);
}

function deterministicNoise(x: number): number {
  const s = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

const SCRIPT_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x = 0) => Math.sin(x),
  cos: (x = 0) => Math.cos(x),
  tan: (x = 0) => Math.tan(x),
  abs: (x = 0) => Math.abs(x),
  min: (...args) => (args.length ? Math.min(...args) : 0),
  max: (...args) => (args.length ? Math.max(...args) : 0),
  pow: (a = 0, b = 1) => Math.pow(a, b),
  sqrt: (x = 0) => Math.sqrt(Math.max(0, x)),
  floor: (x = 0) => Math.floor(x),
  ceil: (x = 0) => Math.ceil(x),
  round: (x = 0) => Math.round(x),
  clamp: (v = 0, lo = 0, hi = 1) => clampNum(v, lo, hi),
  lerp: (a = 0, b = 1, t = 0) => a + (b - a) * t,
  smoothstep: (e0 = 0, e1 = 1, x = 0) => smoothstepFn(e0, e1, x),
  easeIn: easeInFn,
  easeOut: easeOutFn,
  easeInOut: easeInOutFn,
  easeOutBack: easeOutBackFn,
  spring: springFn,
  wave: (x = 0) => Math.sin(x * Math.PI * 2),
  noise: deterministicNoise,
};

// ---------- Safe Tokenizer & Recursive-Descent AST Compiler ----------

type TokenType =
  | 'num'
  | 'id'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'qmark'
  | 'colon'
  | 'assign'
  | 'semi'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  line: number;
}

type ExprNode =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '-' | '+' | '!'; arg: ExprNode }
  | { kind: 'binary'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'ternary'; cond: ExprNode; whenTrue: ExprNode; whenFalse: ExprNode }
  | { kind: 'call'; name: string; args: ExprNode[] };

interface ScriptStatement {
  target: string;
  expr: ExprNode;
  line: number;
}

class ScriptParseError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.line = line;
  }
}

function stripCommentsPreserveLines(src: string): string {
  // Replace block comments with spaces/newlines to keep line numbers accurate
  let out = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  // Strip single-line // comments (and # comments if any)
  out = out
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, '').replace(/^\s*#.*$/, ''))
    .join('\n');
  return out;
}

function tokenizeScript(raw: string): Token[] {
  const src = stripCommentsPreserveLines(raw);
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      // Treat newline as an implicit statement separator
      const prev = tokens[tokens.length - 1];
      if (prev && prev.type !== 'semi') {
        tokens.push({ type: 'semi', value: ';', line });
      }
      line++;
      i++;
      continue;
    }
    if (ch === '\r' || ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    if (ch === ';') {
      tokens.push({ type: 'semi', value: ';', line });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(', line });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')', line });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',', line });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'qmark', value: '?', line });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ':', line });
      i++;
      continue;
    }

    // Two-character operators
    const two = src.slice(i, i + 2);
    if (
      two === '**' ||
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||'
    ) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }

    if (ch === '=') {
      tokens.push({ type: 'assign', value: '=', line });
      i++;
      continue;
    }

    if ('+-*/%<>!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i++;
      continue;
    }

    // Number literal
    if ((ch >= '0' && ch <= '9') || (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      let dotSeen = false;
      while (i < src.length) {
        const c = src[i];
        if (c >= '0' && c <= '9') {
          i++;
        } else if (c === '.' && !dotSeen) {
          dotSeen = true;
          i++;
        } else {
          break;
        }
      }
      const numStr = src.slice(start, i);
      tokens.push({ type: 'num', value: numStr, line });
      continue;
    }

    // Identifier
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < src.length) {
        const c = src[i];
        if (
          (c >= 'a' && c <= 'z') ||
          (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') ||
          c === '_'
        ) {
          i++;
        } else {
          break;
        }
      }
      const word = src.slice(start, i);
      // Skip optional JS variable keywords cleanly
      if (word === 'let' || word === 'const' || word === 'var') {
        continue;
      }
      tokens.push({ type: 'id', value: word, line });
      continue;
    }

    throw new ScriptParseError(`Ký tự không hợp lệ "${ch}" tại dòng ${line}.`, line);
  }

  tokens.push({ type: 'eof', value: '', line });
  return tokens;
}

class ScriptParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? this.tokens[this.tokens.length - 1];
  }

  private consume(): Token {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }

  parseStatements(): ScriptStatement[] {
    const stmts: ScriptStatement[] = [];
    while (this.peek().type !== 'eof') {
      while (this.peek().type === 'semi') this.consume();
      if (this.peek().type === 'eof') break;

      const idTok = this.peek();
      if (idTok.type !== 'id') {
        throw new ScriptParseError(
          `Dòng ${idTok.line}: Mỗi dòng cần dạng "thuộc_tính = biểu_thức" (ví dụ: opacity = easeOut(inP)).`,
          idTok.line
        );
      }
      this.consume();

      const eqTok = this.peek();
      if (eqTok.type !== 'assign') {
        throw new ScriptParseError(
          `Dòng ${idTok.line}: Thiếu dấu "=" sau "${idTok.value}".`,
          idTok.line
        );
      }
      this.consume();

      const expr = this.parseTernary();
      stmts.push({ target: idTok.value, expr, line: idTok.line });

      const next = this.peek();
      if (next.type === 'semi') {
        this.consume();
      } else if (next.type !== 'eof') {
        throw new ScriptParseError(
          `Dòng ${next.line}: Thừa cú pháp "${next.value}" sau biểu thức.`,
          next.line
        );
      }
    }
    return stmts;
  }

  private parseTernary(): ExprNode {
    const cond = this.parseOr();
    if (this.peek().type === 'qmark') {
      this.consume();
      const whenTrue = this.parseTernary();
      const colonTok = this.peek();
      if (colonTok.type !== 'colon') {
        throw new ScriptParseError(
          `Dòng ${colonTok.line}: Thiếu dấu ":" trong toán tử điều kiện ? :.`,
          colonTok.line
        );
      }
      this.consume();
      const whenFalse = this.parseTernary();
      return { kind: 'ternary', cond, whenTrue, whenFalse };
    }
    return cond;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.peek().type === 'op' && this.peek().value === '||') {
      const op = this.consume().value;
      const right = this.parseAnd();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseEq();
    while (this.peek().type === 'op' && this.peek().value === '&&') {
      const op = this.consume().value;
      const right = this.parseEq();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseEq(): ExprNode {
    let left = this.parseRel();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseRel();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseRel(): ExprNode {
    let left = this.parseAdd();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '<' ||
        this.peek().value === '<=' ||
        this.peek().value === '>' ||
        this.peek().value === '>=')
    ) {
      const op = this.consume().value;
      const right = this.parseAdd();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseAdd(): ExprNode {
    let left = this.parseMul();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value;
      const right = this.parseMul();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMul(): ExprNode {
    let left = this.parsePow();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parsePow();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parsePow(): ExprNode {
    const left = this.parseUnary();
    if (this.peek().type === 'op' && this.peek().value === '**') {
      this.consume();
      const right = this.parsePow();
      return { kind: 'binary', op: '**', left, right };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const t = this.peek();
    if (t.type === 'op' && (t.value === '-' || t.value === '+' || t.value === '!')) {
      this.consume();
      return {
        kind: 'unary',
        op: t.value as '-' | '+' | '!',
        arg: this.parseUnary(),
      };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const t = this.peek();
    if (t.type === 'num') {
      this.consume();
      const val = Number(t.value);
      if (!Number.isFinite(val)) {
        throw new ScriptParseError(`Dòng ${t.line}: Số không hợp lệ "${t.value}".`, t.line);
      }
      return { kind: 'num', value: val };
    }

    if (t.type === 'id') {
      this.consume();
      if (this.peek().type === 'lparen') {
        this.consume(); // '('
        const args: ExprNode[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseTernary());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        const closeTok = this.peek();
        if (closeTok.type !== 'rparen') {
          throw new ScriptParseError(
            `Dòng ${t.line}: Thiếu dấu ")" đóng hàm "${t.value}(...)".`,
            t.line
          );
        }
        this.consume();
        if (!(t.value in SCRIPT_FUNCTIONS)) {
          throw new ScriptParseError(
            `Dòng ${t.line}: Không nhận dạng được hàm "${t.value}()".`,
            t.line
          );
        }
        return { kind: 'call', name: t.value, args };
      }
      return { kind: 'var', name: t.value };
    }

    if (t.type === 'lparen') {
      this.consume();
      const inner = this.parseTernary();
      const closeTok = this.peek();
      if (closeTok.type !== 'rparen') {
        throw new ScriptParseError(
          `Dòng ${t.line}: Thiếu dấu ngoặc đóng ")".`,
          t.line
        );
      }
      this.consume();
      return inner;
    }

    throw new ScriptParseError(
      `Dòng ${t.line}: Biểu thức chưa hoàn chỉnh gần "${t.value || 'cuối dòng'}".`,
      t.line
    );
  }
}

function evalExpr(node: ExprNode, env: Record<string, number>): number {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'var':
      return env[node.name] ?? 0;
    case 'unary': {
      const v = evalExpr(node.arg, env);
      if (node.op === '-') return -v;
      if (node.op === '+') return v;
      return v ? 0 : 1;
    }
    case 'binary': {
      if (node.op === '&&') {
        return evalExpr(node.left, env) ? (evalExpr(node.right, env) ? 1 : 0) : 0;
      }
      if (node.op === '||') {
        return evalExpr(node.left, env) ? 1 : evalExpr(node.right, env) ? 1 : 0;
      }
      const l = evalExpr(node.left, env);
      const r = evalExpr(node.right, env);
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return Math.abs(r) < 1e-8 ? 0 : l / r;
        case '%':
          return Math.abs(r) < 1e-8 ? 0 : l % r;
        case '**':
          return Math.pow(l, r);
        case '<':
          return l < r ? 1 : 0;
        case '<=':
          return l <= r ? 1 : 0;
        case '>':
          return l > r ? 1 : 0;
        case '>=':
          return l >= r ? 1 : 0;
        case '==':
          return Math.abs(l - r) < 1e-6 ? 1 : 0;
        case '!=':
          return Math.abs(l - r) >= 1e-6 ? 1 : 0;
        default:
          return 0;
      }
    }
    case 'ternary':
      return evalExpr(node.cond, env)
        ? evalExpr(node.whenTrue, env)
        : evalExpr(node.whenFalse, env);
    case 'call': {
      const fn = SCRIPT_FUNCTIONS[node.name];
      if (!fn) return 0;
      const args = node.args.map((a) => evalExpr(a, env));
      const res = fn(...args);
      return Number.isFinite(res) ? res : 0;
    }
  }
}

// ---------- CSS @keyframes Parser & Interpolator ----------

interface ParsedKeyframeStop {
  pct: number; // 0..1
  opacity?: number;
  translateXFrac?: number;
  translateYFrac?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotate?: number;
  skewX?: number;
  blur?: number;
  spacing?: number;
  clip?: number;
}

function parseCssOffsetUnit(raw: string, referencePx: number): number {
  const s = raw.trim();
  if (s.endsWith('%')) {
    const val = parseFloat(s.slice(0, -1));
    return Number.isFinite(val) ? val / 100 : 0;
  }
  const val = parseFloat(s);
  if (!Number.isFinite(val)) return 0;
  return val / referencePx;
}

function parseCssAngle(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (s.endsWith('rad')) {
    const v = parseFloat(s.slice(0, -3));
    return Number.isFinite(v) ? (v * 180) / Math.PI : 0;
  }
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : 0;
}

function compileKeyframes(code: string): {
  stops: ParsedKeyframeStop[];
  error?: string;
} {
  const cleaned = stripCommentsPreserveLines(code);
  const stopMap = new Map<number, ParsedKeyframeStop>();

  // Match e.g. `0% { ... }`, `from { ... }`, `to { ... }`, `25%, 50% { ... }`
  const blockRegex = /((?:from|to|\d+(?:\.\d+)?%)(?:\s*,\s*(?:from|to|\d+(?:\.\d+)?%))*)\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;
  let blockCount = 0;

  while ((match = blockRegex.exec(cleaned)) !== null) {
    blockCount++;
    const selectors = match[1].split(',').map((s) => s.trim().toLowerCase());
    const body = match[2];

    const patch: Omit<ParsedKeyframeStop, 'pct'> = {};
    const decls = body
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean);

    for (const decl of decls) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = decl.slice(0, colonIdx).trim().toLowerCase();
      const val = decl.slice(colonIdx + 1).trim();

      if (prop === 'opacity') {
        const num = parseFloat(val);
        if (Number.isFinite(num)) patch.opacity = num;
      } else if (prop === 'letter-spacing') {
        const num = parseFloat(val);
        if (Number.isFinite(num)) patch.spacing = num;
      } else if (prop === 'filter') {
        const blurM = /blur\(\s*([^)]+)\)/i.exec(val);
        if (blurM) {
          const num = parseFloat(blurM[1]);
          if (Number.isFinite(num)) patch.blur = num;
        }
      } else if (prop === 'clip-path') {
        // inset(0 100% 0 0) -> right inset percentage
        const insetM = /inset\(\s*([^\s)]+)\s+([^\s)]+)/i.exec(val);
        if (insetM) {
          const rightRaw = insetM[2].trim();
          const rightPct = rightRaw.endsWith('%')
            ? parseFloat(rightRaw)
            : parseFloat(rightRaw);
          if (Number.isFinite(rightPct)) {
            patch.clip = clampNum(1 - rightPct / 100, 0, 1);
          }
        }
      } else if (prop === 'transform') {
        const fnRegex = /([a-zA-Z0-9]+)\(\s*([^)]+)\)/g;
        let tfM: RegExpExecArray | null;
        while ((tfM = fnRegex.exec(val)) !== null) {
          const fn = tfM[1].toLowerCase();
          const args = tfM[2].split(',').map((a) => a.trim());
          if (fn === 'translatex' && args[0]) {
            patch.translateXFrac = parseCssOffsetUnit(args[0], 1080);
          } else if (fn === 'translatey' && args[0]) {
            patch.translateYFrac = parseCssOffsetUnit(args[0], 680);
          } else if (fn === 'translate' && args[0]) {
            patch.translateXFrac = parseCssOffsetUnit(args[0], 1080);
            if (args[1]) patch.translateYFrac = parseCssOffsetUnit(args[1], 680);
          } else if (fn === 'scale' && args[0]) {
            const sx = parseFloat(args[0]);
            if (Number.isFinite(sx)) patch.scale = sx;
            if (args[1]) {
              const sy = parseFloat(args[1]);
              if (Number.isFinite(sx) && Number.isFinite(sy)) {
                patch.scaleX = sx;
                patch.scaleY = sy;
                patch.scale = 1;
              }
            }
          } else if (fn === 'scalex' && args[0]) {
            const sx = parseFloat(args[0]);
            if (Number.isFinite(sx)) patch.scaleX = sx;
          } else if (fn === 'scaley' && args[0]) {
            const sy = parseFloat(args[0]);
            if (Number.isFinite(sy)) patch.scaleY = sy;
          } else if ((fn === 'rotate' || fn === 'rotatez') && args[0]) {
            patch.rotate = parseCssAngle(args[0]);
          } else if (fn === 'skewx' && args[0]) {
            patch.skewX = parseCssAngle(args[0]);
          }
        }
      }
    }

    for (const sel of selectors) {
      let pct = 0;
      if (sel === 'from') pct = 0;
      else if (sel === 'to') pct = 1;
      else if (sel.endsWith('%')) {
        const parsed = parseFloat(sel.slice(0, -1));
        if (!Number.isFinite(parsed)) continue;
        pct = clampNum(parsed / 100, 0, 1);
      } else {
        continue;
      }
      const existing = stopMap.get(pct) ?? { pct };
      stopMap.set(pct, { ...existing, ...patch, pct });
    }
  }

  if (blockCount === 0 || stopMap.size === 0) {
    return {
      stops: [],
      error:
        'Chưa tìm thấy mốc phần trăm CSS @keyframes hợp lệ (ví dụ: 0% { opacity: 0; } 100% { opacity: 1; }).',
    };
  }

  const stops = Array.from(stopMap.values()).sort((a, b) => a.pct - b.pct);
  return { stops };
}

function interpolateStops(
  stops: ParsedKeyframeStop[],
  p: number,
  baseOpacity: number
): AnimationCodeEvalOutput {
  if (stops.length === 0) {
    return {
      opacity: baseOpacity,
      scale: 1,
      scaleX: 1,
      scaleY: 1,
      offsetXFraction: 0,
      offsetYFraction: 0,
      rotationDeg: 0,
      skewXDeg: 0,
      blurPxAt1080: 0,
      letterSpacingPxAt1080: 0,
      glowStrength: 0,
    };
  }

  const clampedP = clampNum(p, 0, 1);
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (clampedP >= stops[i].pct && clampedP <= stops[i + 1].pct) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  if (clampedP <= stops[0].pct) {
    a = stops[0];
    b = stops[0];
  } else if (clampedP >= stops[stops.length - 1].pct) {
    a = stops[stops.length - 1];
    b = stops[stops.length - 1];
  }

  const span = b.pct - a.pct;
  const rawU = span > 1e-5 ? (clampedP - a.pct) / span : 0;
  const u = easeInOutFn(rawU);

  const pick = (key: keyof Omit<ParsedKeyframeStop, 'pct'>, def: number): number => {
    const va = a[key];
    const vb = b[key];
    if (va === undefined && vb === undefined) return def;
    const nA = va ?? def;
    const nB = vb ?? def;
    return nA + (nB - nA) * u;
  };

  const hasClip = stops.some((s) => s.clip !== undefined);

  return {
    opacity: clampNum(pick('opacity', 1) * baseOpacity, 0, 1),
    scale: clampNum(pick('scale', 1), 0.1, 4),
    scaleX: clampNum(pick('scaleX', 1), 0.1, 4),
    scaleY: clampNum(pick('scaleY', 1), 0.1, 4),
    offsetXFraction: clampNum(pick('translateXFrac', 0), -0.8, 0.8),
    offsetYFraction: clampNum(pick('translateYFrac', 0), -0.8, 0.8),
    rotationDeg: clampNum(pick('rotate', 0), -180, 180),
    skewXDeg: clampNum(pick('skewX', 0), -45, 45),
    blurPxAt1080: clampNum(pick('blur', 0), 0, 60),
    letterSpacingPxAt1080: clampNum(pick('spacing', 0), -12, 80),
    clipRevealFraction: hasClip ? clampNum(pick('clip', 1), 0, 1) : undefined,
    glowStrength: 0,
  };
}

// ---------- AST Cache ----------

interface CompiledCodeEntry {
  mode: SafeCodeMode;
  stmts?: ScriptStatement[];
  stops?: ParsedKeyframeStop[];
  error?: string;
  errorLine?: number;
}

const COMPILE_CACHE = new Map<string, CompiledCodeEntry>();

function compileAnimationCode(code: string, mode: SafeCodeMode): CompiledCodeEntry {
  const key = `${mode}\u0000${code}`;
  const cached = COMPILE_CACHE.get(key);
  if (cached) return cached;

  let entry: CompiledCodeEntry;
  if (mode === 'keyframes') {
    const { stops, error } = compileKeyframes(code);
    entry = { mode, stops, error };
  } else {
    try {
      const tokens = tokenizeScript(code);
      const parser = new ScriptParser(tokens);
      const stmts = parser.parseStatements();
      if (stmts.length === 0) {
        entry = {
          mode,
          stmts: [],
          error: 'Chưa có câu lệnh nào (ví dụ: opacity = easeOut(inP)).',
          errorLine: 1,
        };
      } else {
        entry = { mode, stmts };
      }
    } catch (err) {
      if (err instanceof ScriptParseError) {
        entry = { mode, error: err.message, errorLine: err.line };
      } else {
        entry = {
          mode,
          error: err instanceof Error ? err.message : 'Lỗi cú pháp đoạn code hiệu ứng.',
        };
      }
    }
  }

  if (COMPILE_CACHE.size > 160) {
    const firstKey = COMPILE_CACHE.keys().next().value;
    if (firstKey !== undefined) COMPILE_CACHE.delete(firstKey);
  }
  COMPILE_CACHE.set(key, entry);
  return entry;
}

export function validateSafeAnimationCode(
  code: string,
  mode: SafeCodeMode
): AnimationCodeValidationResult {
  const compiled = compileAnimationCode(code, mode);
  return {
    valid: !compiled.error,
    error: compiled.error,
    line: compiled.errorLine,
    statementCount: compiled.stmts?.length ?? compiled.stops?.length ?? 0,
  };
}

export function evaluateSafeAnimationCode(
  code: string,
  mode: SafeCodeMode,
  input: AnimationCodeEvalInput
): AnimationCodeEvalOutput {
  const compiled = compileAnimationCode(code, mode);
  if (compiled.error) {
    return {
      opacity: input.baseOpacity,
      scale: 1,
      scaleX: 1,
      scaleY: 1,
      offsetXFraction: 0,
      offsetYFraction: 0,
      rotationDeg: 0,
      skewXDeg: 0,
      blurPxAt1080: 0,
      letterSpacingPxAt1080: 0,
      glowStrength: 0,
    };
  }

  if (mode === 'keyframes') {
    return interpolateStops(compiled.stops ?? [], input.p, input.baseOpacity);
  }

  const env: Record<string, number> = {
    t: input.t,
    dur: input.dur,
    p: input.p,
    inP: input.inP,
    outP: input.outP,
    PI: Math.PI,
    TAU: Math.PI * 2,
    E: Math.E,
    opacity: 1,
    scale: 1,
    scaleX: 1,
    scaleY: 1,
    offsetX: 0,
    offsetY: 0,
    rotate: 0,
    skewX: 0,
    blur: 0,
    spacing: 0,
    glow: 0,
  };

  let hasReveal = false;
  let hasClip = false;

  for (const stmt of compiled.stmts ?? []) {
    const val = evalExpr(stmt.expr, env);
    env[stmt.target] = Number.isFinite(val) ? val : 0;
    if (stmt.target === 'reveal') hasReveal = true;
    if (stmt.target === 'clip') hasClip = true;
  }

  return {
    opacity: clampNum(env.opacity * input.baseOpacity, 0, 1),
    scale: clampNum(env.scale, 0.05, 4),
    scaleX: clampNum(env.scaleX, 0.05, 4),
    scaleY: clampNum(env.scaleY, 0.05, 4),
    offsetXFraction: clampNum(env.offsetX, -0.8, 0.8),
    offsetYFraction: clampNum(env.offsetY, -0.8, 0.8),
    rotationDeg: clampNum(env.rotate, -180, 180),
    skewXDeg: clampNum(env.skewX, -45, 45),
    blurPxAt1080: clampNum(env.blur, 0, 60),
    letterSpacingPxAt1080: clampNum(env.spacing, -12, 80),
    revealProgress: hasReveal ? clampNum(env.reveal, 0, 1) : undefined,
    clipRevealFraction: hasClip ? clampNum(env.clip, 0, 1) : undefined,
    glowStrength: clampNum(env.glow, 0, 1),
  };
}

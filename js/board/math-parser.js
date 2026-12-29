// Safe mathematical expression parser & evaluator (zero eval/Function)
// Supports +, -, *, /, ^, parentheses, implicit multiplication (2x, 3sin(x)),
// Arabic/Hindi digits, Arabic variable س, constants pi/e, and standard functions.

const ARABIC_DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };

function normalizeExpr(raw) {
  return String(raw || '')
    .trim()
    .replace(/[٠-٩]/g, d => ARABIC_DIGITS[d])
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−|–/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/س/g, 'x')
    .replace(/،/g, ',');
}

const FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: Math.log,
  log: (v) => Math.log10(v),
  log2: Math.log2,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign
};

const CONSTS = {
  pi: Math.PI,
  e: Math.E
};

function tokenize(expr) {
  const s = normalizeExpr(expr);
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      let dots = 0;
      while (i < s.length && /[0-9.]/.test(s[i])) {
        if (s[i] === '.') dots++;
        if (dots > 1) throw new Error('رقم غير صالح');
        num += s[i++];
      }
      tokens.push({ type: 'num', value: parseFloat(num) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/^()|'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error('رمز غير معروف: ' + ch);
  }
  // Insert implicit multiplication: e.g. 2x, 2(x+1), (x+1)(x-1), x sin(x), 2pi
  const out = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = out[out.length - 1];
    if (prev) {
      const prevIsVal = prev.type === 'num' || (prev.type === 'id' && !FUNCS[prev.value]) || (prev.type === 'op' && prev.value === ')');
      const curStartsVal = cur.type === 'num' || cur.type === 'id' || (cur.type === 'op' && cur.value === '(');
      if (prevIsVal && curStartsVal) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

export function compileMathExpression(raw) {
  const tokens = tokenize(raw);
  if (!tokens.length) throw new Error('أدخل صيغة الدالة');
  let pos = 0;

  function peek() { return tokens[pos]; }
  function consume() { return tokens[pos++]; }

  function parseExpr() {
    let left = parseTerm();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      const l = left, r = right;
      left = op === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      const l = left, r = right;
      left = op === '*' ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
    }
    return left;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek() && peek().type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower(); // right-associative
      return (x) => Math.pow(base(x), exp(x));
    }
    return base;
  }

  function parseUnary() {
    if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const operand = parseUnary();
      return op === '-' ? (x) => -operand(x) : operand;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('تعبير غير مكتمل');
    if (tok.type === 'num') {
      consume();
      const v = tok.value;
      return () => v;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const inner = parseExpr();
      if (!peek() || peek().type !== 'op' || peek().value !== ')') {
        throw new Error('قوس غير مغلق');
      }
      consume();
      return inner;
    }
    if (tok.type === 'id') {
      consume();
      if (tok.value === 'x') return (x) => x;
      if (tok.value in CONSTS) {
        const c = CONSTS[tok.value];
        return () => c;
      }
      if (tok.value in FUNCS) {
        const fn = FUNCS[tok.value];
        let arg;
        if (peek() && peek().type === 'op' && peek().value === '(') {
          consume();
          arg = parseExpr();
          if (!peek() || peek().type !== 'op' || peek().value !== ')') {
            throw new Error('قوس الدالة غير مغلق');
          }
          consume();
        } else {
          arg = parseUnary();
        }
        return (x) => fn(arg(x));
      }
      throw new Error('متغير أو دالة غير معروفة: ' + tok.value);
    }
    throw new Error('خطأ في الصيغة قرب: ' + tok.value);
  }

  const fn = parseExpr();
  if (pos < tokens.length) throw new Error('رموز زائدة في الصيغة');
  return fn;
}

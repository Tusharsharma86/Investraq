// Symbol helpers. Investraq uses Yahoo-style symbols:
//   NSE: RELIANCE.NS   BSE: 500325.BO   Index: ^NSEI, ^BSESN
// A bare symbol like "RELIANCE" is treated as NSE.

const VALID = /^\^?[A-Z0-9&\-_.]{1,25}$/;

export function normalizeSymbol(input, defaultExchange = 'NS') {
  if (typeof input !== 'string') throw new Error('Symbol must be text');
  let s = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!s) throw new Error('Symbol is empty');
  if (s.startsWith('NSE:')) s = s.slice(4) + '.NS';
  else if (s.startsWith('BSE:')) s = s.slice(4) + '.BO';
  if (!VALID.test(s)) throw new Error(`Not a valid symbol: ${input}`);
  if (s.startsWith('^') || /\.(NS|BO)$/.test(s) || s.includes('.')) return s;
  return `${s}.${defaultExchange}`;
}

export function exchangeOf(symbol) {
  if (symbol.endsWith('.NS')) return 'NSE';
  if (symbol.endsWith('.BO')) return 'BSE';
  if (symbol.startsWith('^')) return 'INDEX';
  return 'OTHER';
}

export function baseTicker(symbol) {
  return symbol.replace(/\.(NS|BO)$/, '').replace(/^\^/, '');
}

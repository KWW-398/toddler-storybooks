// One-based page numbers in every reader, including the current chapter in Bunny.
(() => {
  'use strict';
  const numbers = new Map();
  function register(words, start, step = 1) {
    words.split(' ').forEach((word, i) => numbers.set(word, start + i * step));
  }
  register('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen', 1);
  register('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth', 1);
  register('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10);
  register('twentieth thirtieth fortieth fiftieth sixtieth seventieth eightieth ninetieth', 20, 10);

  function number(value) {
    const digits = /^(\d+)(st|nd|rd|th)?$/.exec(value);
    if (digits) {
      const n = Number(digits[1]);
      const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : [,'st','nd','rd'][n % 10] || 'th';
      return !digits[2] || digits[2] === suffix ? n : 0;
    }
    if (numbers.has(value)) return numbers.get(value);
    const [tens, units, extra] = value.split(' ');
    const t = numbers.get(tens), u = numbers.get(units);
    return !extra && t >= 20 && tens.endsWith('y') && u < 10 ? t + u : 0;
  }

  // null leaves ordinary commands and answers alone. Zero consumes invalid or
  // unfinished requests so "go back to page 99" never falls through to Back.
  window.pageRequest = function (text, count, final = true) {
    const phrase = String(text || '').toLowerCase().trim()
      .replace(/[.!?,…。，！？]+$/, '').replace(/([a-z])-(?=[a-z])/g, '$1 ')
      .replace(/\s+/g, ' ').replace(/^please,? |,? please$/g, '').trim()
      .replace(/^(?:can|could) you /, '');
    const request = phrase.replace(/^(?:(?:go |turn |take me |jump |skip )?(?:back )?to )?(?:the )?/, '');
    // Wait for "go back ..." and "turn ..." to finish before moving or scoring a word.
    if (!final && (/^(?:(?:go|turn|take me|jump|skip)(?: back)?|back)(?: to(?: .*)?)?$/.test(phrase) ||
        numbers.has(request) || /^(?:last|\d+(?:st|nd|rd|th)?)$/.test(request))) return 0;
    if (!/\bpages?\b/.test(request)) return null;
    if (/^(?:(?:next|previous|prev|prior) page|page before|(?:go )?(?:back|next) (?:a |one )?page|turn (?:the )?page)$/.test(request)) return null;
    if (!final) return 0;
    const match = /^(?:(.+) page|page (?:number )?(.+))$/.exec(request);
    if (!match) return 0;
    const value = match[1] || match[2];
    const n = value === 'last' ? count : number(value);
    return n >= 1 && n <= count ? n : 0;
  };
})();

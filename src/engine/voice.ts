// Parse spoken intake like "two gels and a Tailwind" against the runner's
// food list. No AI: number words plus fuzzy name matching.

import type { FoodItem } from './types';

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, won: 1,
  two: 2, to: 2, too: 2, couple: 2, pair: 2,
  three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  half: 0.5, quarter: 0.25,
};

export interface ParsedIntake {
  items: { foodId: string; name: string; quantity: number }[];
  waterMl: number;
  unparsed: string[];
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

function singular(w: string): string {
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('es') && /(ch|sh|x|s)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9.\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.9;
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

export function matchFood(phrase: string, foods: FoodItem[]): { food: FoodItem; score: number } | undefined {
  const p = norm(phrase);
  if (!p) return undefined;
  let best: { food: FoodItem; score: number } | undefined;
  for (const f of foods) {
    for (const name of [f.name, ...f.aliases]) {
      const score = similarity(p, norm(name));
      if (!best || score > best.score) best = { food: f, score };
    }
  }
  return best && best.score >= 0.6 ? best : undefined;
}

function parseQuantity(words: string[]): { qty: number; rest: string[] } {
  let qty = 1;
  let i = 0;
  if (words[0] !== undefined) {
    const w = words[0];
    if (/^\d+(\.\d+)?$/.test(w)) {
      qty = Number(w);
      i = 1;
    } else if (w in NUMBERS) {
      qty = NUMBERS[w];
      i = 1;
      // "one and a half", "a half"
      if (words[1] === 'half') {
        qty = qty === 1 && (w === 'a' || w === 'an') ? 0.5 : qty * 0.5;
        i = 2;
      }
    }
  }
  const rest = words.slice(i).filter((x) => !['of', 'a', 'an', 'the', 'my', 'some', 'bottle', 'serving'].includes(x) || words.length - i <= 1);
  return { qty, rest };
}

export function parseIntake(text: string, foods: FoodItem[]): ParsedIntake {
  const out: ParsedIntake = { items: [], waterMl: 0, unparsed: [] };
  const cleaned = text.toLowerCase().replace(/one and a half/g, '1.5').replace(/and a half/g, '.5');
  const chunks = cleaned
    .split(/\s*(?:,|\band\b|\bplus\b|\bthen\b|\balso\b|&)\s*/)
    .map((c) => c.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const words = chunk.replace(/[^a-z0-9.\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const { qty, rest } = parseQuantity(words);
    const phrase = rest.join(' ');
    // water: "500 ml water", "a flask of water"
    if (/\bwater\b/.test(phrase) || /^\d+\s*ml$/.test(phrase)) {
      const ml = chunk.match(/(\d+)\s*(ml|milliliter)/);
      const oz = chunk.match(/(\d+)\s*(oz|ounce)/);
      const amount = ml ? Number(ml[1]) : oz ? Math.round(Number(oz[1]) * 29.5735) : qty * 500;
      const food = matchFood(phrase, foods);
      if (!food || norm(food.food.name).indexOf('water') >= 0) {
        out.waterMl += amount;
        continue;
      }
    }
    const m = matchFood(phrase, foods);
    if (m) {
      const existing = out.items.find((x) => x.foodId === m.food.id);
      if (existing) existing.quantity += qty;
      else out.items.push({ foodId: m.food.id, name: m.food.name, quantity: qty });
    } else {
      out.unparsed.push(chunk);
    }
  }
  return out;
}

/** "Logged 2 gels and Tailwind, 300 calories." */
export function confirmationText(parsed: ParsedIntake, foods: FoodItem[]): string {
  const parts = parsed.items.map((i) => {
    const plural = i.quantity !== 1 && !/s$/i.test(i.name) ? `${i.name}s` : i.name;
    return i.quantity === 1 ? i.name : `${fmtQty(i.quantity)} ${plural}`;
  });
  if (parsed.waterMl) parts.push(`${parsed.waterMl} ml water`);
  if (!parts.length) return "Didn't catch that. Saved it to fix after the race.";
  const cal = parsed.items.reduce((a, i) => a + (foods.find((f) => f.id === i.foodId)?.calories ?? 0) * i.quantity, 0);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `Logged ${list}${cal ? `, ${Math.round(cal)} calories` : ''}.${parsed.unparsed.length ? ' Some of it was unclear and is saved for later.' : ''}`;
}

function fmtQty(q: number): string {
  return q === 0.5 ? 'half a' : String(q);
}

import {
  fractionCharacters,
  parseQuantity,
  quantityPattern,
  scaleIngredient,
} from '../models/ingredient-quantity';
import { language, type Language } from '../i18n/i18n';
import { unitSystem, type UnitSystem } from './unit-system';

type Dimension = 'volume' | 'mass' | 'length' | 'temperature';
interface Unit {
  /** Spoons belong to both systems: a tablespoon is 15 ml in either. */
  system: 'metric' | 'imperial' | 'both';
  dimension: Dimension;
  /** Millilitres, grams or centimetres in one unit; unused for temperatures. */
  size: number;
  name?: 'quart' | 'pound' | 'ounce' | 'cup' | 'stick' | 'grader';
}
interface Measure {
  start: number;
  end: number;
  text: string;
  unit: Unit;
  values: number[];
  joiners: string[];
  /** The count in "2 x 400 g", kept as written. */
  count: string;
  decimalComma: boolean;
}

const ounce = 28.35;
const pound = 453.6;
// The 240 ml cup of US nutrition labels; it lands on amounts a decilitre measure can hold.
const cup = 240;
const unit = (
  system: Unit['system'],
  dimension: Dimension,
  size: number,
  name?: Unit['name'],
): Unit => ({ system, dimension, size, name });

const units: [pattern: string, unit: Unit][] = [
  ['fl\\.?\\s*oz|fluid\\s+ounces?', unit('imperial', 'volume', 30)],
  ['cups?', unit('imperial', 'volume', cup, 'cup')],
  ['pints?', unit('imperial', 'volume', 480)],
  ['quarts?|qts?', unit('imperial', 'volume', 960, 'quart')],
  ['gallons?', unit('imperial', 'volume', 3840, 'quart')],
  ['tablespoons?|tbsps?|matsked(?:ar)?|msk', unit('both', 'volume', 15)],
  ['teaspoons?|tsps?|tesked(?:ar)?|tsk', unit('both', 'volume', 5)],
  ['ml|millilit(?:er|re)s?', unit('metric', 'volume', 1)],
  ['cl|centilit(?:er|re)s?', unit('metric', 'volume', 10)],
  ['dl|decilit(?:er|re)s?', unit('metric', 'volume', 100)],
  ['l|lit(?:er|re)s?', unit('metric', 'volume', 1000)],
  ['ounces?|oz', unit('imperial', 'mass', ounce, 'ounce')],
  ['pounds?|lbs?', unit('imperial', 'mass', pound, 'pound')],
  ['sticks?', unit('imperial', 'mass', 113.4, 'stick')],
  ['g|gr|gram(?:me)?s?', unit('metric', 'mass', 1)],
  ['hg|hekto', unit('metric', 'mass', 100)],
  ['kg|kilos?|kilogram(?:me)?s?', unit('metric', 'mass', 1000)],
  ['inch(?:es)?|tum|["″”]', unit('imperial', 'length', 2.54)],
  ['cm|centimet(?:er|re)s?', unit('metric', 'length', 1)],
  ['(?:[°º]|degrees?|grader)\\s*F(?:ahrenheit)?|fahrenheit|F', unit('imperial', 'temperature', 1)],
  ['(?:[°º]|degrees?|grader)\\s*C(?:elsius)?|celsius|C', unit('metric', 'temperature', 1)],
  ['grader', unit('metric', 'temperature', 1, 'grader')],
];
const unitNames = units.map(
  ([pattern, found]) => [new RegExp(`^(?:${pattern})$`, 'i'), found] as const,
);
const amount = `(?:\\d+\\s+(?:and|och|&)\\s+(?:\\d+\\s*[/⁄]\\s*\\d+|[${fractionCharacters}])|${quantityPattern})`;
const joiner = '\\s*[-–—x×]\\s*|\\s+(?:to|or|till|eller)\\s+';
const measurePattern = new RegExp(
  `(?<![\\p{L}\\p{N}${fractionCharacters}.,⁄–—−-]|[\\p{N}${fractionCharacters}]\\s*/)` +
    `(${amount})(?:(${joiner})(${amount}))?(?:(${joiner})(${amount}))?` +
    `(?:\\s*|-)(${units.map(([pattern]) => pattern).join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);

/** An ingredient for the chosen servings, in the measures chosen in Settings. */
export function displayIngredient(
  ingredient: string,
  baseServings: number,
  selectedServings: number,
  system: UnitSystem = unitSystem(),
  words: Language = language(),
): string {
  // Scaling reaches only the first amount, so "1 cup (240 ml)" must become one amount before it.
  const single = system === 'original' ? ingredient : singleMeasures(ingredient, system);
  return convertMeasures(scaleIngredient(single, baseServings, selectedServings), system, words);
}

/**
 * Rewrites the amounts, lengths and temperatures in a text to the chosen system, rounded to what
 * a kitchen can measure. Amounts already in that system stay exactly as written, and when the
 * text gives both, "350°F (175°C)", the author's own one is kept.
 */
export function convertMeasures(
  text: string,
  system: UnitSystem = unitSystem(),
  words: Language = language(),
): string {
  if (system === 'original') return text;
  const single = singleMeasures(text, system);
  let result = '';
  let position = 0;
  for (const measure of readMeasures(single)) {
    // Scaling and totals change the number but not the word: "2 cup" reads "2 cups".
    const converted = !fits(measure, system)
      ? convert(measure, system, words)
      : measure.unit.name === 'cup'
        ? measure.text.replace(/(\s)cups?$/i, Math.max(...measure.values) > 1 ? '$1cups' : '$1cup')
        : undefined;
    if (!converted) continue;
    result += single.slice(position, measure.start) + converted;
    position = measure.end;
    // The dot of "oz." goes with its unit, unless it ends the sentence.
    if (/^\.(?:\s+[\p{Ll}(]|,)/u.test(single.slice(position))) position++;
  }
  return result + single.slice(position);
}

function fits(measure: Measure, system: UnitSystem): boolean {
  return measure.unit.system === 'both' || measure.unit.system === system;
}

function readMeasures(text: string): Measure[] {
  const found: Measure[] = [];
  for (const match of text.matchAll(measurePattern)) {
    const [whole, first, join1, second, join2, third, name] = match;
    const unit = unitNames.find(([pattern]) => pattern.test(name))?.[1];
    const amounts = [first, second, third].filter((value) => value !== undefined);
    let values = amounts.map((value) => parseQuantity(value.replace(/\s+(?:and|och|&)\s+/i, ' ')));
    let joiners = [join1, join2].filter((value) => value !== undefined);
    if (!unit || values.some((value) => !Number.isFinite(value) || value < 0)) continue;
    let count = '';
    if (unit.dimension !== 'length' && joiners.some((value) => /[x×]/i.test(value))) {
      const last = joiners.map((value) => /[x×]/i.test(value)).lastIndexOf(true);
      count = amounts
        .slice(0, last + 1)
        .map((value, index) => value + joiners[index])
        .join('');
      values = values.slice(last + 1);
      joiners = joiners.slice(last + 1);
    }
    const start = match.index;
    const end = start + whole.length;
    if (!isMeasure(unit, name, Math.max(...values), text.slice(0, start), text.slice(end)))
      continue;
    found.push({
      start,
      end,
      text: whole,
      unit,
      values,
      joiners,
      count,
      decimalComma: amounts.some((value) => value.includes(',')),
    });
  }
  return found;
}

/** Words and signs that are only sometimes a unit. */
function isMeasure(
  unit: Unit,
  name: string,
  value: number,
  before: string,
  after: string,
): boolean {
  if (/^[cf]$/i.test(name)) return value >= (name === name.toUpperCase() ? 30 : 100);
  // "Vrid 90 grader" is a turn, not heat.
  if (unit.name === 'grader') return value >= 100;
  if (unit.name === 'stick')
    return /^\s+(?:\([^)]*\)\s*)?(?:[\p{L}-]+\s+){0,2}(?:butter|margarine)\b/iu.test(after);
  if (unit.name === 'pound') return !/^\s+cakes?\b/i.test(after);
  // "Divide between 12 cups" counts moulds.
  if (unit.name === 'cup')
    return (
      /^\s+of\b/i.test(after) ||
      !/\b(?:among|between|into|fill|line|the|muffin)\s+(?:the\s+)?$/i.test(before)
    );
  // A closing quotation mark after a number is not inches.
  if (name === '"') return (before.split('"').length - 1) % 2 === 0;
  return true;
}

/** Keeps one of two amounts that say the same thing, and adds up "1 lb 4 oz". */
function singleMeasures(text: string, system: UnitSystem): string {
  const measures = readMeasures(text);
  let result = '';
  let position = 0;
  for (let index = 0; index + 1 < measures.length; index++) {
    const [first, second] = [measures[index], measures[index + 1]];
    const between = text.slice(first.end, second.start);
    if (
      system === 'metric' &&
      first.unit.name === 'pound' &&
      second.unit.name === 'ounce' &&
      first.values.length + second.values.length === 2 &&
      /^\.?,?\s*(?:and\s+)?$/i.test(between)
    ) {
      const ounces = first.values[0] * 16 + second.values[0];
      result += `${text.slice(position, first.start)}${first.count}${Number(ounces.toFixed(2))} oz`;
      position = second.end;
      index++;
      continue;
    }
    const gap =
      /^\.?\s*(\(|\/|\bor\b|\beller\b)\s*(?:(?:about|approx\.?|roughly|ca\.?|or|eller)\s+|[~≈=]\s*)?$/i.exec(
        between,
      );
    if (!gap || fits(first, system) === fits(second, system)) continue;
    const same = first.unit.dimension === second.unit.dimension;
    // A mismatch means they are different amounts, or only the first was scaled.
    if (same ? !equivalent(first, second) : /or|eller/i.test(gap[1])) continue;
    let end = second.end;
    let rest = '';
    if (gap[1] === '(') {
      const close = /^\.?\s*(\)|[,;]\s*)/.exec(text.slice(end));
      if (!close) continue;
      end += close[0].length;
      if (close[1] !== ')') rest = ' (';
    }
    const kept = fits(first, system) ? first : second;
    result += text.slice(position, first.start) + kept.text + rest;
    position = end;
    index++;
  }
  return result + text.slice(position);
}

function equivalent(first: Measure, second: Measure): boolean {
  const [a, b] = [first, second].map(({ unit, values }) => {
    const value = values.at(-1)!;
    return unit.dimension !== 'temperature'
      ? value * unit.size
      : unit.system === 'metric'
        ? value
        : ((value - 32) * 5) / 9;
  });
  return first.unit.dimension === 'temperature'
    ? Math.abs(a - b) <= 15
    : Math.abs(a - b) <= 0.2 * Math.max(a, b);
}

/** A unit to write amounts in: how big it is, and the steps its amounts are rounded to. */
interface Scale {
  word: string | ((value: number) => string);
  size: number;
  round: (value: number) => number;
  decimals?: boolean;
}

function convert(measure: Measure, system: UnitSystem, words: Language): string | undefined {
  const { unit, values, joiners, count } = measure;
  const metric = system === 'metric';
  if (unit.dimension === 'temperature') {
    const degrees = values.map((value) =>
      roundTemperature(metric ? ((value - 32) * 5) / 9 : (value * 9) / 5 + 32, metric),
    );
    return `${count}${join(degrees.map(String), joiners)} ${metric ? '°C' : '°F'}`;
  }
  const sizes = values.map((value) => value * unit.size);
  const largest = Math.max(...sizes);
  if (!largest) return undefined;
  const scale =
    unit.dimension === 'volume'
      ? metric
        ? metricVolume(largest, unit)
        : imperialVolume(largest, words)
      : unit.dimension === 'mass'
        ? metric
          ? metricMass(largest)
          : imperialMass(largest)
        : metric
          ? { word: 'cm', size: 1, round: (value: number) => toStep(value, value < 5 ? 0.5 : 1) }
          : {
              word: words === 'sv' ? 'tum' : 'inch',
              size: 2.54,
              round: (value: number) => toStep(value, value < 4 ? 0.25 : value < 8 ? 0.5 : 1),
            };
  if (!scale) return undefined;
  const rounded = sizes.map((size) => scale.round(size / scale.size));
  const comma = measure.decimalComma || words === 'sv';
  const written = rounded.map((value) =>
    scale.decimals ? String(value).replace('.', comma ? ',' : '.') : formatFraction(value),
  );
  const word = typeof scale.word === 'string' ? scale.word : scale.word(Math.max(...rounded));
  return `${count}${join(written, joiners)} ${word}`;
}

function metricVolume(ml: number, from: Unit): Scale {
  // These units come from English recipes, so the spoons beside them are English too.
  if (ml < 14) return { word: 'tsp', size: 5, round: (value) => toStep(value, 0.25) };
  const spoons = Math.round(ml / 15) * 15;
  if (ml <= 62 && Math.abs(spoons - ml) < Math.abs(50 - ml))
    return { word: 'tbsp', size: 15, round: (value) => toStep(value, 0.5) };
  if (ml >= 2000 || (from.name === 'quart' && ml >= 900))
    return { word: 'l', size: 1000, round: (value) => toStep(value, value < 5 ? 0.25 : 0.5) };
  return {
    word: 'dl',
    size: 100,
    round: (value) => toStep(value, value < 2 ? 0.25 : value < 10 ? 0.5 : 1),
  };
}

function imperialVolume(ml: number, words: Language): Scale {
  const swedish = words === 'sv';
  if (ml < 14)
    return { word: swedish ? 'tsk' : 'tsp', size: 5, round: (value) => toStep(value, 0.25) };
  const cups: Scale = {
    word: (value) => (value > 1 ? 'cups' : 'cup'),
    size: cup,
    round: roundCups,
  };
  const spoons: Scale = {
    word: swedish ? 'msk' : 'tbsp',
    size: 15,
    round: (value) => toStep(value, value < 4 ? 0.5 : 1),
  };
  const error = (scale: Scale) => Math.abs(scale.round(ml / scale.size) * scale.size - ml) / ml;
  if (ml < cup / 2 && error(cups) > error(spoons) + 0.02) return spoons;
  if (ml >= 16 * cup)
    return { word: 'quarts', size: 4 * cup, round: (value) => toStep(value, 0.5) };
  return cups;
}

function metricMass(grams: number): Scale {
  if (roundGrams(grams) >= 1000)
    return {
      word: 'kg',
      size: 1000,
      round: (value) => Number(toStep(value, value < 5 ? 0.1 : 0.5).toFixed(1)),
      decimals: true,
    };
  return { word: 'g', size: 1, round: roundGrams };
}

function imperialMass(grams: number): Scale | undefined {
  // Too little for a kitchen scale in ounces; grams are clearer.
  if (grams < 7) return undefined;
  const pounds: Scale = { word: 'lb', size: pound, round: (value) => toStep(value, 0.25) };
  const value = grams / pound;
  if (value >= 2 || (value > 0.97 && Math.abs(toStep(value, 0.25) - value) / value <= 0.03))
    return pounds;
  return {
    word: 'oz',
    size: ounce,
    round: (ounces) => toStep(ounces, ounces < 4 ? 0.25 : ounces < 10 ? 0.5 : 1),
  };
}

function roundGrams(grams: number): number {
  return toStep(grams, grams < 10 ? 1 : grams < 250 ? 5 : grams < 500 ? 10 : 25);
}

function roundCups(value: number): number {
  if (value >= 4) return toStep(value, value < 10 ? 0.5 : 1);
  const whole = Math.floor(value);
  const parts = [whole ? 0 : 1 / 4, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, whole ? 1 : 7 / 8, 1];
  return whole + nearest(value - whole, parts);
}

/** Oven heat snaps to the marks on the dial; lower heat, such as in meat, to the degree. */
function roundTemperature(degrees: number, metric: boolean): number {
  if (degrees < (metric ? 120 : 250)) return Math.round(degrees);
  const mark = toStep(degrees, 25);
  return Math.abs(mark - degrees) <= (metric ? 5 : 8) ? mark : toStep(degrees, 5);
}

/** The nearest step, never rounding an amount away to nothing. */
function toStep(value: number, step: number): number {
  return value > 0 ? Math.max(step, Math.round(value / step) * step) : 0;
}

function nearest(value: number, options: number[]): number {
  return options.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best,
  );
}

const fractionSigns: [number, string][] = [
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [7 / 8, '⅞'],
];
function formatFraction(value: number): string {
  const whole = Math.floor(value + 0.01);
  const sign = fractionSigns.find(([part]) => Math.abs(value - whole - part) < 0.01)?.[1] ?? '';
  return sign ? `${whole || ''}${sign}` : String(whole);
}

/** A range that rounds to one amount is written once; the sides of a tin always stay. */
function join(values: string[], joiners: string[]): string {
  return values.slice(1).reduce((text, value, index) => {
    const between = joiners[index];
    return value === values[index] && !/[x×]/i.test(between) ? text : text + between + value;
  }, values[0]);
}

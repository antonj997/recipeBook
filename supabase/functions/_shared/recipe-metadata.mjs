import { loadRecipeHtml } from './recipe-html.mjs';

const text = (value) =>
  typeof value === 'string'
    ? loadRecipeHtml(value.replace(/<br\b[^>]*>|<\/p>/gi, ' '), true)
        .root()
        .text()
        .replace(/\s+/g, ' ')
        .trim()
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
const list = (value) =>
  (Array.isArray(value) ? value : [value]).flatMap((v) => text(v).split(/[,;]\s*/)).filter(Boolean);
const unique = (values) => [...new Map(values.map((v) => [v.toLocaleLowerCase(), v])).values()];

// Durations are stored in minutes. A missing total is not inferred: resting time may differ.
function minutes(value) {
  if (typeof value !== 'string') return undefined;
  const m = value.match(
    /^P(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i,
  );
  if (!m || !m.slice(1).some(Boolean)) return undefined;
  const n =
    Number(m[1] || 0) * 10080 +
    Number(m[2] || 0) * 1440 +
    Number(m[3] || 0) * 60 +
    Number(m[4] || 0) +
    Number(m[5] || 0) / 60;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}

function imageUrl(value, base) {
  for (const item of Array.isArray(value) ? value : [value]) {
    const candidates = typeof item === 'string' ? [item] : [item?.url, item?.contentUrl];
    for (const candidate of candidates) {
      if (typeof candidate !== 'string' || !candidate.trim()) continue;
      try {
        const url = new URL(candidate, base);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port)
          return url.href;
      } catch {
        /* Ignore malformed optional images. */
      }
    }
  }
  return undefined;
}

export function extractInstructions(value, sourceUrl, section = '', result = []) {
  if (Array.isArray(value)) {
    value.forEach((item) => extractInstructions(item, sourceUrl, section, result));
  } else if (typeof value === 'string') {
    if (text(value)) result.push({ text: text(value), section });
  } else if (value && typeof value === 'object') {
    const types = [value['@type']].flat();
    if (types.some((t) => typeof t === 'string' && /(?:^|\/)HowToSection$/.test(t))) {
      extractInstructions(
        value.itemListElement,
        sourceUrl,
        [section, text(value.name).replace(/\s*:$/, '')].filter(Boolean).join(' / '),
        result,
      );
    } else if (text(value.text)) {
      result.push({
        text: text(value.text),
        section,
        imageUrl: imageUrl(value.image, sourceUrl),
      });
    } else if (value.itemListElement) {
      extractInstructions(value.itemListElement, sourceUrl, section, result);
    } else if (value.item) {
      extractInstructions(value.item, sourceUrl, section, result);
    } else if (text(value.name)) {
      result.push({ text: text(value.name), section, imageUrl: imageUrl(value.image, sourceUrl) });
    }
  }
  return result;
}

export function extractIngredients(value, section = '', result = []) {
  if (Array.isArray(value)) value.forEach((item) => extractIngredients(item, section, result));
  else if (typeof value === 'string' && text(value)) result.push({ text: text(value), section });
  else if (value && typeof value === 'object') {
    if (value.itemListElement)
      extractIngredients(value.itemListElement, text(value.name) || section, result);
    else if (value.item) extractIngredients(value.item, section, result);
    else {
      const label = [text(value.value), text(value.unitText), text(value.name)]
        .filter(Boolean)
        .join(' ');
      if (label) result.push({ text: label, section });
    }
  }
  return result;
}

// Keep site-specific reads scoped to the recipe, never comments or related recipes.
function perPortionNutrition(source) {
  const basis = text(source?.servingSize);
  // Do not relabel per-100g or whole-recipe values as a portion.
  if (basis && !/per portion|per serving|per port|^1\s*(serving|portion)|^one serving/i.test(basis))
    return undefined;
  const result = { servingSize: 'Per portion' };
  for (const key of ['calories', 'proteinContent', 'carbohydrateContent', 'fatContent']) {
    const raw = text(source?.[key]).replace(/,/g, '.');
    let match = raw.match(
      key === 'calories' ? /(\d+(?:\.\d+)?)\s*(?:kcal|calories)/i : /(\d+(?:\.\d+)?)\s*g\b/i,
    );
    let amount = match ? Number(match[1]) : undefined;
    if (amount === undefined && key === 'calories') {
      match = raw.match(/(\d+(?:\.\d+)?)\s*kj/i);
      if (match) amount = Math.round(Number(match[1]) / 4.184);
    }
    if (amount === undefined && /^\d+(?:\.\d+)?$/.test(raw)) amount = Number(raw);
    if (amount !== undefined) result[key] = amount + (key === 'calories' ? ' kcal' : ' g');
  }
  return Object.keys(result).length > 1 ? result : undefined;
}

// Recept.se's displayed recipe has headings and numeric kcal that its JSON-LD
// omits or misformats. Read only that recipe's inert JSON prop, never execute it.
function receptPageExtras($, sourceUrl, ingredients, recipe) {
  let page;
  try {
    page = JSON.parse($('page-recipe').first().attr(':recipe') ?? 'null');
  } catch {
    return {};
  }
  if (
    typeof page?.slug !== 'string' ||
    new URL(sourceUrl).pathname.replace(/\/+$/, '') !== '/recept/' + page.slug ||
    text(page.title) !== text(recipe.name)
  )
    return {};

  const result = {};
  const calories = page.nutrition?.calories;
  if (typeof calories === 'number' && Number.isFinite(calories) && calories >= 0) {
    result.nutrition = { ...recipe.nutrition, calories: Math.round(calories) + ' kcal' };
  }

  if (!Array.isArray(page.ingredient_groups)) return result;
  const rows = [];
  for (const group of page.ingredient_groups) {
    if (!Array.isArray(group?.ingredients)) return result;
    for (const item of group.ingredients) {
      rows.push({
        section: text(group.title),
        names: [item?.ingredient?.name_singular, item?.ingredient?.name_plural],
      });
    }
  }
  const comparable = (value) =>
    text(value)
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  // Quantities in this prop are per serving. Preserve JSON-LD amounts and order;
  // attach headings only if every ingredient name matches its corresponding row.
  if (
    rows.length === ingredients.length &&
    rows.every((row, index) =>
      row.names.some(
        (name) =>
          comparable(name) &&
          (' ' + comparable(ingredients[index].text) + ' ').includes(' ' + comparable(name) + ' '),
      ),
    )
  ) {
    result.ingredientSections = rows.map((row) => row.section);
  }
  return result;
}

function pageExtras($, sourceUrl, ingredients, recipe) {
  if (new URL(sourceUrl).hostname === 'recept.se')
    return receptPageExtras($, sourceUrl, ingredients, recipe);
  const result = {};
  if (new URL(sourceUrl).hostname === 'www.ica.se') {
    const health = $('.health-section').first();
    const serving = text(health.find('h2').first().text());
    if (serving) {
      result.nutrition = {
        servingSize: [serving, text(health.find('.tooltip-text').text())]
          .filter(Boolean)
          .join('. '),
      };
      const names = {
        Energi: 'calories',
        Fett: 'fatContent',
        Salt: 'saltContent',
        Kolhydrater: 'carbohydrateContent',
        Protein: 'proteinContent',
      };
      health.find('.health-section__wrapper').each((_, el) => {
        const key = names[text($(el).find('.health-section__type').text())];
        const value = text($(el).children('span').last().text());
        if (key && value) result.nutrition[key] = value;
      });
    }
    const groups = [];
    let heading = '';
    $('.ingredients-list')
      .first()
      .find('h3, h4, .ingredients-list-group__card')
      .each((_, el) => {
        if (/^h[34]$/.test(el.tagName)) heading = text($(el).text());
        else groups.push({ text: text($(el).text()), section: heading });
      });
    // Only attach headings when DOM and structured-data ingredient order agree.
    const comparable = (s) => s.replace(/\s+/g, '').toLocaleLowerCase();
    if (
      groups.length === ingredients.length &&
      groups.every((g, i) => comparable(g.text) === comparable(ingredients[i].text))
    ) {
      result.ingredientSections = groups.map((g) => g.section);
    }
  }
  return result;
}

// Words of a line in any order, so "Kallt vatten 1½ dl" in a table matches "1½ dl kallt vatten".
const wordsOf = (value) =>
  text(value)
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}½¼¾⅓⅔]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .sort()
    .join(' ');
// A heading that names the whole list rather than a group within it.
const listHeading = /^(ingredienser|ingredients|ingrediens\w*)\b/i;

// Many sites show ingredient groups ("Sauce:", "To serve:") only on the page, not in their
// structured data. Find the page's rows for the structured ingredients, in order, and take each
// row's nearest heading inside that list. All or nothing: if any ingredient is missing, or no
// heading is found inside the list, the structured list stays ungrouped.
function pageGroups($, ingredients) {
  const wanted = ingredients.map((item) => wordsOf(item.text));
  if (!wanted.length || wanted.some((words) => !words)) return undefined;
  const nodes = $('h2, h3, h4, h5, h6, li, tr').toArray();
  const rows = [];
  for (const node of nodes) {
    if (rows.length === wanted.length) break;
    if (/^h[2-6]$/.test(node.tagName)) continue;
    if (wordsOf($(node).text()) === wanted[rows.length]) rows.push(node);
  }
  if (rows.length !== wanted.length) return undefined;
  // The list is the closest element holding every matched row; headings above it are not groups.
  let list = rows[0].parent;
  while (list && !rows.every((row) => $.contains(list, row))) list = list.parent;
  if (!list) return undefined;
  const sections = [];
  let heading = '';
  for (const node of nodes) {
    if (!$.contains(list, node)) continue;
    if (/^h[2-6]$/.test(node.tagName)) {
      const label = text($(node).text()).replace(/\s*:$/, '');
      heading = listHeading.test(label) ? '' : label;
    } else if (rows[sections.length] === node) sections.push(heading);
    if (sections.length === rows.length) break;
  }
  return sections.some(Boolean) ? sections : undefined;
}

export function extractMetadata(recipe, $, sourceUrl, ingredients, steps) {
  const nutrition = {};
  for (const key of [
    'servingSize',
    'calories',
    'proteinContent',
    'carbohydrateContent',
    'fatContent',
  ]) {
    const v = text(recipe.nutrition?.[key]);
    if (v) nutrition[key] = v;
  }
  const category = list(recipe.recipeCategory).join(', ');
  const extras = pageExtras($, sourceUrl, ingredients, recipe);
  // ICA's conditional allergy substitutions and climate advice are not recipe details.
  // Also guard JSON fields when a publisher appends the same labelled blocks there.
  const recipeText = (value) => {
    const cleaned = text(value);
    return new URL(sourceUrl).hostname === 'www.ica.se'
      ? cleaned.split(/(?:för alla|klimatanpassa)\s*:/i)[0].trim()
      : cleaned;
  };
  return {
    description:
      unique(
        [recipeText(recipe.description), recipeText(recipe.substitutions)].filter(Boolean),
      ).join('\n\n') || undefined,
    totalTime: minutes(recipe.totalTime),
    category: category || undefined,
    nutrition: perPortionNutrition(extras.nutrition || nutrition),
    ingredientSections:
      extras.ingredientSections ||
      (ingredients.some((i) => i.section) ? undefined : pageGroups($, ingredients)) ||
      ingredients.map((i) => i.section),
    stepDetails: steps.map(({ section, imageUrl }) => ({ section, imageUrl })),
  };
}

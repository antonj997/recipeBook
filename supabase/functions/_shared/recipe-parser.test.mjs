import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRecipe } from './recipe-parser.mjs';

const sourceUrl = new URL('https://recept.se/recept/testbiffar');
const schema = {
  '@type': 'Recipe',
  name: 'Testbiffar',
  recipeYield: 4,
  recipeIngredient: [
    '600 g blandfärs',
    '2 soltorkade tomater',
    '½ gurka',
    '2 dl yoghurt',
    'sallad',
  ],
  recipeInstructions: [{ '@type': 'HowToStep', text: 'Blanda och stek.' }],
  nutrition: { servingSize: '1 portion', calories: '623415 calories', proteinContent: '35.8 g' },
};
const ingredient = (name, plural = name) => ({
  ingredient: { name_singular: name, name_plural: plural },
});
const page = {
  slug: 'testbiffar',
  title: 'Testbiffar',
  nutrition: { calories: 623.415, kilojoules: 2608.365 },
  ingredient_groups: [
    {
      title: 'Färsbiffar',
      ingredients: [ingredient('blandfärs'), ingredient('soltorkad tomat', 'soltorkade tomater')],
    },
    { title: 'Tzatziki', ingredients: [ingredient('gurka', 'gurkor'), ingredient('yoghurt')] },
    { title: 'Servering', ingredients: [ingredient('sallad')] },
  ],
};
function html(data = page, recipe = schema) {
  const attribute = JSON.stringify(data)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
  return `<script type="application/ld+json">${JSON.stringify(recipe)}</script><page-recipe :recipe="${attribute}"></page-recipe>`;
}

test('recovers Recept.se ingredient headings in JSON-LD order without changing quantities', () => {
  const recipe = parseRecipe(html(), sourceUrl);
  assert.deepEqual(recipe.ingredientSections, [
    'Färsbiffar',
    'Färsbiffar',
    'Tzatziki',
    'Tzatziki',
    'Servering',
  ]);
  assert.deepEqual(recipe.ingredients, schema.recipeIngredient);
  assert.equal(recipe.servings, 4);
});

test('uses the numeric page calories when Recept.se JSON-LD has lost the decimal separator', () => {
  const recipe = parseRecipe(html(), sourceUrl);
  assert.deepEqual(recipe.nutrition, {
    servingSize: 'Per portion',
    calories: '623 kcal',
    proteinContent: '35.8 g',
  });
});

for (const [label, data] of [
  ['another recipe slug', { ...page, slug: 'unrelated' }],
  ['another title', { ...page, title: 'Unrelated recipe' }],
  ['malformed data', null],
]) {
  test(`does not borrow metadata from ${label}`, () => {
    const recipe = parseRecipe(html(data), sourceUrl);
    assert.deepEqual(recipe.ingredientSections, ['', '', '', '', '']);
    assert.equal(recipe.nutrition.calories, '623415 kcal');
  });
}

test('does not attach headings if ingredient counts differ', () => {
  const data = structuredClone(page);
  data.ingredient_groups[0].ingredients.pop();
  assert.deepEqual(parseRecipe(html(data), sourceUrl).ingredientSections, ['', '', '', '', '']);
});

test('does not attach headings to unrelated or reordered ingredients even if the counts match', () => {
  const data = structuredClone(page);
  data.ingredient_groups[0].ingredients.reverse();
  assert.deepEqual(parseRecipe(html(data), sourceUrl).ingredientSections, ['', '', '', '', '']);
});

test('preserves explicit structured ingredient sections when optional page groups do not match', () => {
  const recipe = {
    ...schema,
    recipeIngredient: [
      { name: 'Dough', itemListElement: ['2 dl flour'] },
      { name: 'Filling', itemListElement: ['1 apple'] },
    ],
  };
  assert.deepEqual(parseRecipe(html(page, recipe), sourceUrl).ingredientSections, [
    'Dough',
    'Filling',
  ]);
});

test('ignores invalid optional page JSON without breaking the import', () => {
  const input = html().replace(/:recipe="[^"]*"/, ':recipe="not JSON"');
  assert.equal(parseRecipe(input, sourceUrl).title, 'Testbiffar');
});

for (const calories of [null, -1, '623.415', 'not a number']) {
  test(`does not coerce an invalid page calorie value (${calories})`, () => {
    const recipe = parseRecipe(html({ ...page, nutrition: { calories } }), sourceUrl);
    assert.equal(recipe.nutrition.calories, '623415 kcal');
  });
}

test('does not relabel per-100g nutrition as per portion', () => {
  assert.equal(
    parseRecipe(
      html(page, { ...schema, nutrition: { ...schema.nutrition, servingSize: '100 g' } }),
      sourceUrl,
    ).nutrition,
    undefined,
  );
});

test('leaves other sites and their calorie units unchanged', () => {
  const recipe = parseRecipe(
    html(page, { ...schema, nutrition: { servingSize: '1 serving', calories: '2092 kJ' } }),
    new URL('https://www.koket.se/testbiffar'),
  );
  assert.equal(recipe.nutrition.calories, '500 kcal');
  assert.deepEqual(recipe.ingredientSections, ['', '', '', '', '']);
});

test('keeps existing ICA headings when DOM and schema ingredients match', () => {
  const body =
    '<div class="ingredients-list"><h3>Färs</h3><div class="ingredients-list-group__card">600 g blandfärs</div></div>';
  const input = html(page, { ...schema, recipeIngredient: ['600 g blandfärs'] }) + body;
  assert.deepEqual(
    parseRecipe(input, new URL('https://www.ica.se/recept/test-123/')).ingredientSections,
    ['Färs'],
  );
});

test('rejects deeply nested recipe sections before extracting their contents', () => {
  let instruction = { '@type': 'HowToStep', text: 'Cook.' };
  for (let i = 0; i < 40; i++)
    instruction = { '@type': 'HowToSection', itemListElement: [instruction] };
  assert.throws(
    () => parseRecipe(html(page, { ...schema, recipeInstructions: [instruction] }), sourceUrl),
    /too much data/,
  );
});

test('rejects excessively nested HTML before constructing the recipe DOM', () => {
  const wrapped = '<div>'.repeat(5000) + html() + '</div>'.repeat(5000);
  assert.throws(() => parseRecipe(wrapped, sourceUrl), /webpage is too complex/);
});

test('cannot bypass HTML depth limits with self-closing non-void tags', () => {
  const wrapped = '<div/>'.repeat(500) + html();
  assert.throws(() => parseRecipe(wrapped, sourceUrl), /webpage is too complex/);
});

test('rejects a very broad HTML DOM before building it', () => {
  const wrapped = '<span>x</span>'.repeat(20_001) + html();
  assert.throws(() => parseRecipe(wrapped, sourceUrl), /webpage is too complex/);
});

test('does not count HTML-like recipe text inside inert JSON as page elements', () => {
  const recipe = { ...schema, publisher: { name: '<div/>'.repeat(500) } };
  assert.equal(parseRecipe(html(page, recipe), sourceUrl).title, 'Testbiffar');
});

for (const labelSize of [250, 30000]) {
  test('bounds repeated extracted step sections with ' + labelSize + '-character labels', () => {
    let instruction = Array.from({ length: 500 }, () => ({ '@type': 'HowToStep', text: 'Cook.' }));
    for (let i = 0; i < 20; i++)
      instruction = {
        '@type': 'HowToSection',
        name: 'a'.repeat(labelSize),
        itemListElement: instruction,
      };
    assert.throws(
      () => parseRecipe(html(page, { ...schema, recipeInstructions: instruction }), sourceUrl),
      /too much data/,
    );
  });
}

// Any site: ingredient groups shown on the page, matched row by row with the structured list.
const grouped = {
  ...schema,
  name: 'Apelsinkyckling',
  recipeIngredient: [
    '500 g kycklinglårfilé',
    '1½ dl kallt vatten',
    '5 dl olja, till fritering',
    '½ dl kallt vatten',
    '1 tsk salt',
    '3½ dl svart ris',
  ],
};
const groupedUrl = new URL('https://www.example.se/recept/apelsinkyckling/');
const table = (rows) =>
  `<table><tbody>${rows
    .map(([name, amount]) => `<tr><th><span> ${name} </span></th><td> ${amount} </td></tr>`)
    .join('')}</tbody></table>`;
const groupedPage = (groups, before = '<h1>Apelsinkyckling</h1><h2>Ingredienser</h2>') =>
  `<script type="application/ld+json">${JSON.stringify(grouped)}</script>${before}<div class="ingredients">${groups
    .map(
      ([heading, rows]) =>
        `<div class="group">${heading ? `<h3>${heading}</h3>` : ''}${table(rows)}</div>`,
    )
    .join('')}</div><h2>Gör så här</h2><ol><li>Stek.</li></ol>`;
const arlaGroups = [
  [
    '',
    [
      ['Kycklinglårfilé', '500 g'],
      ['Kallt vatten', '1½ dl'],
    ],
  ],
  ['', [['Olja, till fritering', '5 dl']]],
  [
    'Apelsinsås:',
    [
      ['Kallt vatten', '½ dl'],
      ['Salt', '1 tsk'],
    ],
  ],
  ['Till servering:', [['Svart ris', '3½ dl']]],
];

test('reads ingredient groups from the page when the structured list has none', () => {
  // Names and amounts in separate cells still match "500 g kycklinglårfilé"; the page title and
  // the heading above the whole list are not groups, and a trailing colon is dropped.
  assert.deepEqual(parseRecipe(groupedPage(arlaGroups), groupedUrl).ingredientSections, [
    '',
    '',
    '',
    'Apelsinsås',
    'Apelsinsås',
    'Till servering',
  ]);
});

test('reads headed groups from plain lists too', () => {
  const list = (heading, items) =>
    `<h4>${heading}</h4><ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
  const input =
    `<script type="application/ld+json">${JSON.stringify(grouped)}</script><section>` +
    list('Kyckling', ['500 g kycklinglårfilé', '1½ dl kallt vatten', '5 dl olja, till fritering']) +
    list('Sås', ['½ dl kallt vatten', '1 tsk salt']) +
    list('Servering', ['3½ dl svart ris']) +
    '</section>';
  assert.deepEqual(parseRecipe(input, groupedUrl).ingredientSections, [
    'Kyckling',
    'Kyckling',
    'Kyckling',
    'Sås',
    'Sås',
    'Servering',
  ]);
});

test('adds no page groups unless every ingredient is found on the page', () => {
  const missing = arlaGroups.map(([heading, rows]) => [
    heading,
    rows.filter(([n]) => n !== 'Salt'),
  ]);
  assert.deepEqual(parseRecipe(groupedPage(missing), groupedUrl).ingredientSections, [
    '',
    '',
    '',
    '',
    '',
    '',
  ]);
});

test('does not take a heading from outside the ingredient list as a group', () => {
  const ungrouped = [['', arlaGroups.flatMap(([, rows]) => rows)]];
  assert.deepEqual(
    parseRecipe(groupedPage(ungrouped, '<h2>Ingredienser för 4 portioner</h2>'), groupedUrl)
      .ingredientSections,
    ['', '', '', '', '', ''],
  );
});

test('drops the trailing colon from instruction group names', () => {
  const recipe = parseRecipe(
    `<script type="application/ld+json">${JSON.stringify({
      ...schema,
      recipeInstructions: [
        {
          '@type': 'HowToSection',
          name: 'Apelsinsås:',
          itemListElement: [{ '@type': 'HowToStep', text: 'Koka ihop.' }],
        },
      ],
    })}</script>`,
    groupedUrl,
  );
  assert.equal(recipe.stepDetails[0].section, 'Apelsinsås');
});

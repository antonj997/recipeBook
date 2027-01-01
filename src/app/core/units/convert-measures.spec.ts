import { convertMeasures, displayIngredient } from './convert-measures';
import { setUnitSystem, unitSystem } from './unit-system';

describe('measures in the chosen system', () => {
  const metric = (text: string) => convertMeasures(text, 'metric', 'en');
  const imperial = (text: string) => convertMeasures(text, 'imperial', 'en');

  it.each([
    ['1 cup milk', '2½ dl milk'],
    ['2 cups flour', '5 dl flour'],
    ['1/4 cup sugar', '4 tbsp sugar'],
    ['⅓ cup oil', '¾ dl oil'],
    ['1 1/2 cups rice', '3½ dl rice'],
    ['1 and 1/2 cups rice', '3½ dl rice'],
    ['1-2 cups stock', '2½-5 dl stock'],
    ['2 to 3 cups stock', '5 to 7 dl stock'],
    ['8 fl oz cream', '2½ dl cream'],
    ['1 quart stock', '1 l stock'],
    ['8 oz. cream cheese', '225 g cream cheese'],
    ['1 lb beef', '450 g beef'],
    ['3 lbs potatoes', '1.4 kg potatoes'],
    ['1 lb 4 oz beef', '575 g beef'],
    ['2 sticks unsalted butter', '225 g unsalted butter'],
    ['1 (14 oz) can tomatoes', '1 (400 g) can tomatoes'],
    ['2 x 14-oz cans tomatoes', '2 x 400 g cans tomatoes'],
    ['a 9x13-inch pan', 'a 23x33 cm pan'],
    ['a 9" tin', 'a 23 cm tin'],
    ['Bake at 350°F for 20 minutes.', 'Bake at 175 °C for 20 minutes.'],
    ['Heat to 400 degrees F.', 'Heat to 200 °C.'],
    ['Heat to 375-400F', 'Heat to 190-200 °C'],
    ['until it reads 165°F', 'until it reads 74 °C'],
    ['Add 2 oz. Stir.', 'Add 55 g. Stir.'],
  ])('metric: %s → %s', (from, to) => expect(metric(from)).toBe(to));

  it.each([
    ['5 dl mjölk', '2 cups mjölk'],
    ['2,5 dl mjölk', '1 cup mjölk'],
    ['1 dl socker', '7 tbsp socker'],
    ['3 dl socker', '1¼ cups socker'],
    ['1½ dl socker', '⅔ cup socker'],
    ['200 g smör', '7 oz smör'],
    ['500 g färs', '18 oz färs'],
    ['1 kg potatis', '2¼ lb potatis'],
    ['2 g saffran', '2 g saffran'],
    ['en form, 20 x 30 cm', 'en form, 8 x 12 inch'],
    ['Sätt ugnen på 175 grader.', 'Sätt ugnen på 350 °F.'],
    ['225 °C', '435 °F'],
  ])('imperial: %s → %s', (from, to) => expect(imperial(from)).toBe(to));

  it('uses Swedish spoons and decimals in Swedish', () => {
    expect(convertMeasures('1 dl socker', 'imperial', 'sv')).toBe('7 msk socker');
    expect(convertMeasures('3 lbs potatoes', 'metric', 'sv')).toBe('1,4 kg potatoes');
  });

  it('keeps the author’s own amount when the text gives both', () => {
    expect(metric('1 cup (240 ml) milk')).toBe('240 ml milk');
    expect(metric('8 oz / 225g cheese')).toBe('225g cheese');
    expect(metric('1 lb (450 g, about 3) carrots')).toBe('450 g (about 3) carrots');
    expect(metric('Bake at 350°F (180°C).')).toBe('Bake at 180°C.');
    expect(metric('Bake at 200°C/400°F.')).toBe('Bake at 200°C.');
    expect(imperial('250 g (2 cups) flour')).toBe('2 cups flour');
  });

  it.each([
    '2 tbsp oil',
    '2 msk olja',
    '2,5 dl mjölk',
    '500 g färs',
    '3 eggs',
    'salt',
    'Cook 5 min, step 2 in the pan',
    'Divide between 12 cups',
    '1 pound cake',
    '2 cinnamon sticks',
    '2 cupcakes',
    'Keep at -18°C',
    'Heat the oven to 350°',
  ])('leaves %s alone in metric', (text) => expect(metric(text)).toBe(text));

  it('matches the word cup to its amount', () => {
    expect(displayIngredient('1 cup milk', 4, 8, 'imperial', 'en')).toBe('2 cups milk');
    expect(displayIngredient('2 cups milk', 4, 2, 'imperial', 'en')).toBe('1 cup milk');
  });

  it('scales before rounding, and only once when the recipe gives both', () => {
    expect(displayIngredient('1/3 cup oil', 4, 12, 'metric', 'en')).toBe('2½ dl oil');
    expect(displayIngredient('1 cup (240 ml) milk', 4, 8, 'metric', 'en')).toBe('480 ml milk');
    expect(displayIngredient('1 lb 4 oz beef', 4, 8, 'metric', 'en')).toBe('1.1 kg beef');
    expect(displayIngredient('1 cup milk', 4, 8, 'original', 'en')).toBe('2 cup milk');
    // An amount whose second half was not scaled must not fall back to that half.
    expect(metric('2 cups (240 ml) milk')).toBe('5 dl (240 ml) milk');
  });

  it('is metric until another system is chosen, and remembers the choice', () => {
    expect(unitSystem()).toBe('metric');
    setUnitSystem('imperial');
    expect(convertMeasures('5 dl milk')).toBe('2 cups milk');
    expect(localStorage.getItem('recipebook:units:v1')).toBe('imperial');
    setUnitSystem('original');
    expect(convertMeasures('350°F and 5 dl')).toBe('350°F and 5 dl');
    setUnitSystem('metric');
    expect(localStorage.getItem('recipebook:units:v1')).toBeNull();
  });
});

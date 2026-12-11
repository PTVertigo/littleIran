import { CATEGORY_MAX_LENGTH, escapeLike, filterConditions, parseCategoryFilter, parseSearch, SEARCH_MAX_LENGTH } from '../src/search';

// REQ-3.7.1 / REQ-4.1.1
describe('parseSearch', () => {
  it('has no words when there is no search', () => {
    expect(parseSearch(undefined)).toEqual({ terms: [] });
    expect(parseSearch('')).toEqual({ terms: [] });
    expect(parseSearch('   \t ')).toEqual({ terms: [] });
  });

  it('splits what was typed into words, ignoring extra spaces', () => {
    expect(parseSearch('  persian   restaurant ')).toEqual({ terms: ['persian', 'restaurant'] });
  });

  it('keeps the case as typed, because the database compares without case', () => {
    expect(parseSearch('Persian')).toEqual({ terms: ['Persian'] });
  });

  it('keeps Persian words and symbols as they are', () => {
    expect(parseSearch('رستوران health & wellness')).toEqual({ terms: ['رستوران', 'health', '&', 'wellness'] });
  });

  it('uses only the first five words', () => {
    expect(parseSearch('a b c d e f g')).toEqual({ terms: ['a', 'b', 'c', 'd', 'e'] });
  });

  it('accepts a search at the length limit and refuses one over it', () => {
    expect(parseSearch('a'.repeat(SEARCH_MAX_LENGTH))).toEqual({ terms: ['a'.repeat(SEARCH_MAX_LENGTH)] });
    expect(parseSearch('a'.repeat(SEARCH_MAX_LENGTH + 1))).toEqual({ error: `Search for at most ${SEARCH_MAX_LENGTH} characters.` });
  });

  it.each([['a', 'b'], { x: 'y' }, 5, true, null])('refuses %p, which is not one phrase', (value) => {
    expect(parseSearch(value)).toEqual({ error: 'Search for a single phrase.' });
  });

  it('refuses a null character, which the database cannot store', () => {
    expect(parseSearch('pers\0ian')).toEqual({ error: 'That search contains characters that are not allowed.' });
  });
});

describe('escapeLike', () => {
  it.each([
    ['plain', 'plain'],
    ['50%', '50\\%'],
    ['a_b', 'a\\_b'],
    ['back\\slash', 'back\\\\slash'],
    ['%_\\', '\\%\\_\\\\'],
    ["'; DROP TABLE businesses;--", "'; DROP TABLE businesses;--"],
  ])('turns %p into %p', (input, expected) => {
    expect(escapeLike(input)).toBe(expected);
  });
});

// REQ-3.7.4
describe('parseCategoryFilter', () => {
  it('has no category filter when none is given, or it is blank', () => {
    expect(parseCategoryFilter(undefined)).toEqual({ category: null });
    expect(parseCategoryFilter('')).toEqual({ category: null });
    expect(parseCategoryFilter('   ')).toEqual({ category: null });
  });

  it('keeps the name as given, trimmed, with its spaces and symbols', () => {
    expect(parseCategoryFilter('  Health & Wellness ')).toEqual({ category: 'Health & Wellness' });
    expect(parseCategoryFilter('Retail')).toEqual({ category: 'Retail' });
  });

  it('accepts a name at the length limit and refuses one over it', () => {
    expect(parseCategoryFilter('a'.repeat(CATEGORY_MAX_LENGTH))).toEqual({ category: 'a'.repeat(CATEGORY_MAX_LENGTH) });
    expect(parseCategoryFilter('a'.repeat(CATEGORY_MAX_LENGTH + 1))).toEqual({ error: 'That category name is too long.' });
  });

  it.each([['a', 'b'], { x: 'y' }, 5, true, null])('refuses %p, which is not one name', (value) => {
    expect(parseCategoryFilter(value)).toEqual({ error: 'Choose a single category.' });
  });

  it('refuses a null character, which the database cannot store', () => {
    expect(parseCategoryFilter('Re\0tail')).toEqual({ error: 'That category contains characters that are not allowed.' });
  });
});

// REQ-3.7.1 to 3.7.6 the filtering logic of the three lists
describe('filterConditions', () => {
  const columns = ['b.name', 'c.name'];

  it('adds nothing without a search or a category', () => {
    expect(filterConditions([], null, columns)).toEqual({ params: [], sql: '' });
  });

  it('requires every word, each in any of the columns', () => {
    expect(filterConditions(['persian', 'tea'], null, columns)).toEqual({
      params: ['%persian%', '%tea%'],
      sql: 'AND (b.name ILIKE $1 OR c.name ILIKE $1) AND (b.name ILIKE $2 OR c.name ILIKE $2)',
    });
  });

  it('matches a category without regard to case', () => {
    expect(filterConditions([], 'Retail', columns)).toEqual({ params: ['Retail'], sql: 'AND lower(c.name) = lower($1)' });
  });

  it('combines a search and a category, numbering the category after the words', () => {
    expect(filterConditions(['tea'], 'Retail', ['p.title', 'p.content'])).toEqual({
      params: ['%tea%', 'Retail'],
      sql: 'AND (p.title ILIKE $1 OR p.content ILIKE $1) AND lower(c.name) = lower($2)',
    });
  });

  // REQ-4.1.1
  it('never puts what was typed into the SQL, and takes wildcards literally', () => {
    const typed = "'; DROP TABLE users;--";

    const { params, sql } = filterConditions([typed, '50%_'], typed, columns);

    expect(sql).not.toContain('DROP');
    expect(sql).not.toContain('50');
    expect(params).toEqual([`%${typed}%`, '%50\\%\\_%', typed]);
  });
});

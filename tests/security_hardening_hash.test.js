import { describe, it, expect } from 'vitest';
import vm from 'vm';
import { loadFunction } from './helpers/app-source.js';

const CATEGORIES = [
  { id: 'obst', hasArticles: true, words: [{ id: 'obst.apfel', n: 'Apfel', a: 'der' }] },
  { id: 'tiere', hasArticles: true, words: [{ id: 'tiere.hund', n: 'Hund', a: 'der' }] }
];
const ACCOUNT_SUBS = ['goal', 'voice', 'backup', 'sync', 'about'];
const CAT_MODES = ['mcq', 'written', 'article', 'plural', 'listen', 'conj', 'quiz', 'review'];
const FREE_MODES = ['globalMcq', 'globalWritten', 'diffMcq', 'diffWritten', 'srsReview', 'starredReview', 'conj'];

function makeViewFromHash() {
  const sb = { CATEGORIES, ACCOUNT_SUBS };
  vm.createContext(sb);
  vm.runInContext(loadFunction('viewFromHash') + '\n;this.__v = viewFromHash;', sb);
  return (hash) => sb.__v(hash);
}

function expectScreen(result, screen) {
  expect(result).toMatchObject({ screen });
}

describe('L-2: malformed routes fall back instead of white-screening', () => {
  it('keeps every route generated from real categories unchanged', () => {
    const v = makeViewFromHash();
    for (const cat of CATEGORIES) {
      expect(v(`#/sections/${cat.id}`)).toMatchObject({ screen: 'modes', catId: cat.id });
      expect(v(`#/sections/${cat.id}/words`)).toMatchObject({ screen: 'wordlist', catId: cat.id });
      expect(v(`#/train/${cat.id}/flashcards`)).toMatchObject({ screen: 'flashcards', catId: cat.id });
      for (const mode of CAT_MODES) {
        expect(v(`#/train/${cat.id}/${mode}`)).toMatchObject({ screen: 'exercise', catId: cat.id, mode });
      }
    }
    expect(v('#/home')).toMatchObject({ screen: 'home' });
    expect(v('#/sections')).toMatchObject({ screen: 'sections' });
    expect(v('#/review')).toMatchObject({ screen: 'review' });
    expect(v('#/review/starred')).toMatchObject({ screen: 'starredList' });
    expect(v('#/review/global')).toMatchObject({ screen: 'globalReview' });
    expect(v('#/review/difficult')).toMatchObject({ screen: 'difficultBank' });
    expect(v('#/progress')).toMatchObject({ screen: 'progress' });
    expect(v('#/progress/mastered')).toMatchObject({ screen: 'progress', progressSub: 'mastered' });
    expect(v('#/account/backup')).toMatchObject({ screen: 'account', accountSub: 'backup' });
    for (const mode of FREE_MODES) {
      expect(v(`#/train/${mode}`)).toMatchObject({ screen: 'exercise', mode });
    }
  });

  it('does not crash or route to a bad screen for unknown categories', () => {
    const v = makeViewFromHash();
    expectScreen(v('#/sections/nope'), 'sections');
    expect(v('#/sections/nope').catId == null).toBe(true);
    expectScreen(v('#/sections/nope/words'), 'sections');
    expectScreen(v('#/train/nope/mcq'), 'home');
    expectScreen(v('#/train/nope/flashcards'), 'home');
  });

  it('does not allow unknown exercise modes', () => {
    const v = makeViewFromHash();
    expectScreen(v('#/train/obst/nope'), 'home');
    expectScreen(v('#/train/obst/__proto__'), 'home');
    expectScreen(v('#/train/nope'), 'home');
  });

  it('rejects prototype keys, encoded traversal and extremely long hashes', () => {
    const v = makeViewFromHash();
    expectScreen(v('#/sections/__proto__'), 'sections');
    expectScreen(v('#/train/__proto__/mcq'), 'home');
    expectScreen(v('#/sections/%2e%2e%2f'), 'sections');
    expectScreen(v('#/train/%2e%2e/mcq'), 'home');
    const longHash = '#' + 'a'.repeat(100000);
    expect(() => v(longHash)).not.toThrow();
    expectScreen(v(longHash), 'home');
  });

  it('adds an undefined-category guard to modes, wordlist, exercise and flashcards', () => {
    const make = (name, extra) => {
      const sb = Object.assign({
        CATEGORIES,
        view: { screen: 'modes', catId: 'nope', mode: null, highlightIdx: null },
        app: { innerHTML: '' },
        renderHome: () => { sb.homeCalled = true; },
        go: () => { sb.goCalled = true; }
      }, extra || {});
      vm.createContext(sb);
      vm.runInContext(loadFunction(name) + `\n;this.__r = ${name};`, sb);
      return sb;
    };

    const modes = make('renderModes', {
      categoryProgressPct: () => { throw new Error('guard missing'); },
      pluralReady: () => { throw new Error('guard missing'); },
      computeConjMasteredCount: () => 0
    });
    expect(() => modes.__r()).not.toThrow();
    expect(modes.homeCalled).toBe(true);

    const wordlist = make('renderWordList', {
      coreCountFor: () => { throw new Error('guard missing'); }
    });
    expect(() => wordlist.__r()).not.toThrow();
    expect(wordlist.homeCalled).toBe(true);

    const exercise = make('renderExercise', {
      view: { screen: 'exercise', catId: 'nope', mode: 'mcq', highlightIdx: null }
    });
    expect(() => exercise.__r()).not.toThrow();
    expect(exercise.homeCalled).toBe(true);

    const flashcards = make('renderFlashcards', {
      view: { screen: 'flashcards', catId: 'nope', mode: null, highlightIdx: null },
      exState: null
    });
    expect(() => flashcards.__r()).not.toThrow();
    expect(flashcards.goCalled).toBe(true);
  });
});

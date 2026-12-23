import assert from 'node:assert/strict';
import test from 'node:test';
import { claimRoadmapIntro } from '../../utils/roadmapIntro';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

test('the introduction is shared across visits and tabs, but a new film can open once', () => {
  const localStorage = storage();
  const browser = { localStorage, sessionStorage: storage() };
  assert.equal(claimRoadmapIntro(browser), true);
  assert.equal(claimRoadmapIntro(browser), false);
  assert.equal(claimRoadmapIntro({ localStorage, sessionStorage: storage() }), false);
  assert.equal(claimRoadmapIntro(browser, 'next-film'), true);
  assert.equal(claimRoadmapIntro(browser, 'next-film'), false);
  assert.equal(claimRoadmapIntro({ localStorage: storage(), sessionStorage: storage() }), true);
});

test('a full local store falls back to the current tab', () => {
  const localStorage = {
    getItem: () => null,
    setItem() {
      throw new Error('Quota exceeded');
    },
  };
  const browser = { localStorage, sessionStorage: storage() };
  assert.equal(claimRoadmapIntro(browser), true);
  assert.equal(claimRoadmapIntro(browser), false);
  assert.equal(claimRoadmapIntro({ localStorage, sessionStorage: storage() }), true);
});

test('blocked storage still allows a single introduction while navigating', () => {
  const browser = {
    get localStorage(): never {
      throw new Error('Storage blocked');
    },
    get sessionStorage(): never {
      throw new Error('Storage blocked');
    },
  };
  assert.equal(claimRoadmapIntro(browser, 'blocked-film'), true);
  assert.equal(claimRoadmapIntro(browser, 'blocked-film'), false);
});

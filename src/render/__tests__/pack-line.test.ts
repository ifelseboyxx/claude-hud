import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fitParts } from '../pack-line.ts';

void describe('fitParts', () => {
  void it('sheds a lower-priority suffix before dropping higher-priority sibling parts', () => {
    const parts = [
      { text: 'Model', priority: 100 },
      { text: 'Ctx 34%', priority: 70, suffix: { text: ' cmp:2', priority: 55 } },
      { text: '5h 76%', priority: 60 },
    ];
    assert.equal(fitParts('', ' │ ', parts, 30), 'Model │ Ctx 34% cmp:2 │ 5h 76%');
    assert.equal(fitParts('', ' │ ', parts, 24), 'Model │ Ctx 34% │ 5h 76%');
    assert.equal(fitParts('', ' │ ', parts, 16), 'Model │ Ctx 34%');
  });

  void it('drops the whole part when suffix priority is at least host priority in multi-part rows, and still sheds suffix when sole part overflows', () => {
    const multiParts = [
      { text: 'Model', priority: 100 },
      { text: 'Ctx 34%', priority: 70, suffix: { text: ' cmp:2', priority: 70 } },
    ];
    assert.equal(fitParts('', ' │ ', multiParts, 18), 'Model');

    const higherSuffixParts = [
      { text: 'Model', priority: 100 },
      { text: 'Ctx 34%', priority: 70, suffix: { text: ' cmp:2', priority: 90 } },
    ];
    assert.equal(fitParts('', ' │ ', higherSuffixParts, 18), 'Model');

    const solePart = [{ text: 'Ctx 34%', priority: 70, suffix: { text: ' cmp:2', priority: 90 } }];
    assert.equal(fitParts('', ' │ ', solePart, 10), 'Ctx 34%');
  });

  void it('ignores an empty suffix so it never lowers a host part priority', () => {
    const withActiveSuffix = [
      { text: 'Model', priority: 100, suffix: { text: ' tag', priority: 10 } },
      { text: 'Git', priority: 80 },
    ];
    assert.equal(fitParts('', ' │ ', withActiveSuffix, 11), 'Model │ Git');

    const withEmptySuffix = [
      { text: 'Model', priority: 100, suffix: { text: '', priority: 10 } },
      { text: 'Git', priority: 80 },
    ];
    assert.equal(fitParts('', ' │ ', withEmptySuffix, 8), 'Model');
  });
});

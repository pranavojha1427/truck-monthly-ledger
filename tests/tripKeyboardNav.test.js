import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAdjacentField,
  getArrowHorizontalDirection,
  shouldNavigateHorizontally,
} from '../client/src/utils/tripKeyboardNav.js';

test('getArrowHorizontalDirection recognizes plain Left/Right and ignores modifiers', () => {
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowRight' }), 1);
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowLeft' }), -1);
  assert.equal(getArrowHorizontalDirection({ key: 'Enter' }), 0);
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowRight', shiftKey: true }), 0);
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowLeft', altKey: true }), 0);
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowRight', ctrlKey: true }), 0);
  assert.equal(getArrowHorizontalDirection({ key: 'ArrowRight', isComposing: true }), 0);
});

test('shouldNavigateHorizontally moves immediately across number, date, and button controls', () => {
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'number', value: '1', selectionStart: null, selectionEnd: null },
    ),
    true,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'INPUT', type: 'number', value: '5000', selectionStart: null, selectionEnd: null },
    ),
    true,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'date', value: '2026-12-02', selectionStart: null, selectionEnd: null },
    ),
    true,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'BUTTON' },
    ),
    true,
  );
});

test('shouldNavigateHorizontally respects text cursor position in Place/Notes unless at edge or all selected', () => {
  // Empty text input -> shifts either direction
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'text', value: '', selectionStart: 0, selectionEnd: 0 },
    ),
    true,
  );

  // Caret in middle of "Mankar" -> allow editing letters inside cell
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 3, selectionEnd: 3 },
    ),
    false,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 3, selectionEnd: 3 },
    ),
    false,
  );

  // Caret at right edge after typing "Mankar" -> Right shifts to Bhada, Left moves back inside word
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 6, selectionEnd: 6 },
    ),
    true,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 6, selectionEnd: 6 },
    ),
    false,
  );

  // Caret at left edge -> Left shifts to Trip
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 0, selectionEnd: 0 },
    ),
    true,
  );

  // All selected on keyboard arrival -> both Left and Right shift cleanly across columns
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowRight' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 0, selectionEnd: 6 },
    ),
    true,
  );
  assert.equal(
    shouldNavigateHorizontally(
      { key: 'ArrowLeft' },
      { tagName: 'INPUT', type: 'text', value: 'Mankar', selectionStart: 0, selectionEnd: 6 },
    ),
    true,
  );
});

test('getAdjacentField shifts Trip -> Place -> Bhada and stops cleanly at edges', () => {
  const fields = ['trip_date', 'trip_count', 'place', 'bhada', 'tel_amount', 'km', 'maal_price', '__save__'];
  assert.equal(getAdjacentField(fields, 'trip_count', 1), 'place');
  assert.equal(getAdjacentField(fields, 'place', 1), 'bhada');
  assert.equal(getAdjacentField(fields, 'place', -1), 'trip_count');
  assert.equal(getAdjacentField(fields, '__save__', -1), 'maal_price');
  assert.equal(getAdjacentField(fields, 'trip_date', -1), null);
  assert.equal(getAdjacentField(fields, '__save__', 1), null);
});

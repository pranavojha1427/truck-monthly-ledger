/**
 * Return -1 for ArrowLeft, 1 for ArrowRight, or 0 for other keys / modifier combos.
 */
export function getArrowHorizontalDirection(event) {
  if (!event || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return 0;
  }
  if (event.key === 'ArrowLeft') return -1;
  if (event.key === 'ArrowRight') return 1;
  return 0;
}

/**
 * Determine whether Left/Right arrow should move focus to the neighboring cell
 * instead of moving the text caret inside the current input.
 */
export function shouldNavigateHorizontally(event, targetEl = event?.currentTarget) {
  const dir = getArrowHorizontalDirection(event);
  if (!dir || !targetEl) return false;

  const tag = String(targetEl.tagName || '').toLowerCase();
  if (tag !== 'input') return true;

  const type = String(targetEl.type || 'text').toLowerCase();
  if (type !== 'text' && type !== 'search') {
    return true;
  }

  const val = String(targetEl.value || '');
  const start = targetEl.selectionStart;
  const end = targetEl.selectionEnd;
  if (start === null || start === undefined || end === null || end === undefined) {
    return true;
  }

  if (val.length === 0) return true;
  if (start === 0 && end === val.length) return true;
  if (dir < 0) return start === 0 && end === 0;
  return start === val.length && end === val.length;
}

/**
 * Return the next or previous field name inside `fields`, or null at the edges.
 */
export function getAdjacentField(fields, currentField, direction) {
  const idx = fields.indexOf(currentField);
  if (idx === -1) return null;
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= fields.length) return null;
  return fields[nextIdx];
}

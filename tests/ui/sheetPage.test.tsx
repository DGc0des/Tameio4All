// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Sheet } from '../../src/ui/Sheet';

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

it('the page behind is inert while any sheet is open, and the focus goes back to it', () => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  const page = (sheets: number) => (
    <>
      <button type="button">Άνοιγμα</button>
      {sheets > 0 && <Sheet title="Πρώτο" onClose={() => {}}>1</Sheet>}
      {sheets > 1 && <Sheet title="Δεύτερο" onClose={() => {}}>2</Sheet>}
    </>
  );
  const view = render(page(0), { container: root });
  const opener = screen.getByRole('button', { name: 'Άνοιγμα' });
  opener.focus();
  view.rerender(page(2));
  expect(root.hasAttribute('inert')).toBe(true);
  view.rerender(page(1));
  expect(root.hasAttribute('inert')).toBe(true);
  view.rerender(page(0));
  expect(root.hasAttribute('inert')).toBe(false);
  expect(document.activeElement).toBe(opener);
});

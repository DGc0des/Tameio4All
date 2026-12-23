// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/app/ErrorBoundary';

afterEach(cleanup);

function Boom(): never {
  throw new Error('boom');
}

describe('ErrorBoundary', () => {
  it('does not claim the data was saved — a crash may happen before any save', () => {
    // React logs the thrown error to the console; that is expected noise for this test only.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    render(
      <ErrorBoundary reload={reload}>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Ανανέωσε τη σελίδα για να συνεχίσεις.')).toBeTruthy();
    expect(screen.queryByText(/αποθηκευτεί/)).toBeNull();
    // The reload is the app's own (it switches to a waiting build).
    fireEvent.click(screen.getByRole('button', { name: 'Ανανέωση' }));
    expect(reload).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

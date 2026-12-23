// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeaderMenu } from '../../src/features/register/HeaderMenu';

afterEach(cleanup);

describe('HeaderMenu', () => {
  it('has no Αποβάρα or Προσωπικό item and cycles theme', () => {
    const onTheme = vi.fn();
    render(<HeaderMenu themePref="system" onOwner={vi.fn()} onTheme={onTheme} />);
    fireEvent.click(screen.getByRole('button', { name: 'Μενού' }));
    expect(screen.queryByRole('button', { name: 'Αποβάρα' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Προσωπικό' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Θέμα: Αυτόματο' }));
    expect(onTheme).toHaveBeenCalled();
  });
});

describe('HeaderMenu closing', () => {
  it('closes on Escape key', () => {
    render(<HeaderMenu themePref="system" onOwner={vi.fn()} onTheme={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Μενού' }));
    expect(screen.getByRole('button', { name: 'Διαχείριση καταστήματος' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Διαχείριση καταστήματος' })).toBeNull();
  });

  it('closes on pointerdown outside the menu', () => {
    render(<HeaderMenu themePref="system" onOwner={vi.fn()} onTheme={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Μενού' }));
    expect(screen.getByRole('button', { name: 'Διαχείριση καταστήματος' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('button', { name: 'Διαχείριση καταστήματος' })).toBeNull();
  });

  it('runs a menu item and closes', () => {
    const onOwner = vi.fn();
    render(<HeaderMenu themePref="system" onOwner={onOwner} onTheme={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Μενού' }));
    fireEvent.click(screen.getByRole('button', { name: 'Διαχείριση καταστήματος' }));
    expect(onOwner).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Διαχείριση καταστήματος' })).toBeNull();
  });
});

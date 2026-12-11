import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ThemeToggle } from './theme-toggle';

function setSystemDark(dark: boolean) {
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: dark,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia;
}

// Light and dark mode switch. The theme is the data-theme attribute on <html>, saved in localStorage
describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('starts in the theme the operating system asks for', () => {
    setSystemDark(true);
    render(<ThemeToggle />);

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('starts light when the operating system does not ask for dark', () => {
    setSystemDark(false);
    render(<ThemeToggle />);

    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches theme, remembers the choice and puts it first next time', async () => {
    setSystemDark(false);
    const { unmount } = render(<ThemeToggle />);

    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('theme')).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(localStorage.getItem('theme')).toBe('light');

    // A saved choice beats the operating system on the next visit
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    unmount();
    setSystemDark(false);
    render(<ThemeToggle />);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('works with the keyboard', async () => {
    setSystemDark(false);
    render(<ThemeToggle />);

    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('still works when the browser blocks storage', async () => {
    setSystemDark(false);
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<ThemeToggle />);

    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    jest.restoreAllMocks();
  });
});

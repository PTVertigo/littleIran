import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { ErrorPage } from './error';

function Broken(): never {
  throw new Error('database password is hunter2 at /srv/app/secret.ts:12');
}

const show = (path: string) =>
  render(
    <RouterProvider
      router={createMemoryRouter(
        [
          { path: '/broken', element: <Broken />, errorElement: <ErrorPage /> },
          { path: '*', element: <ErrorPage /> },
        ],
        { initialEntries: [path] },
      )}
    />,
  );

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

// REQ-4.2.1 / 4.2.4
describe('ErrorPage', () => {
  it('says an unknown address was not found, with a way home', () => {
    show('/nowhere');

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
  });

  it('shows plain words when a page crashes, never the error itself', () => {
    show('/broken');

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/hunter2|secret\.ts|database/);
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch } from '../test/render';
import { CategoryFilter } from './category-filter';

const categories = { status: 200, body: { categories: [{ id: '1', name: 'Restaurant' }, { id: '2', name: 'Retail' }] } };
const pressed = () => screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent);

afterEach(() => {
  jest.restoreAllMocks();
});

// REQ-3.7.4 to 3.7.6 the filtering logic of the category buttons
describe('CategoryFilter', () => {
  it('asks for the categories of its kind and presses All when none is chosen', async () => {
    const fetchMock = mockFetch(categories);
    render(<CategoryFilter type="forum" selected="" onSelect={() => {}} />);

    await screen.findByRole('group', { name: 'Filter by category' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/categories?type=forum');
    expect(pressed()).toEqual(['All']);
  });

  it('presses the chosen category, whatever its case in the address', async () => {
    mockFetch(categories);
    render(<CategoryFilter type="business" selected="retail" onSelect={() => {}} />);

    await screen.findByRole('group');
    expect(pressed()).toEqual(['Retail']);
  });

  it('presses nothing for a category that does not exist', async () => {
    mockFetch(categories);
    render(<CategoryFilter type="business" selected="Nothing" onSelect={() => {}} />);

    await screen.findByRole('group');
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);
  });

  it('reports the name that was chosen, and an empty one for All', async () => {
    mockFetch(categories);
    const onSelect = jest.fn();
    render(<CategoryFilter type="business" selected="Retail" onSelect={onSelect} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restaurant' }));
    await userEvent.click(screen.getByRole('button', { name: 'All' }));

    expect(onSelect.mock.calls).toEqual([['Restaurant'], ['']]);
  });

  // REQ-4.2.4
  it('leaves the filter out when the categories cannot be loaded', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch({ status: 500, body: { error: 'Something went wrong. Please try again.' } });
    const { container } = render(<CategoryFilter type="event" selected="" onSelect={() => {}} />);

    await waitFor(() => expect(log).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

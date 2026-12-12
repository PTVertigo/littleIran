import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const person = { id: '1', email: 'a@x.ca', firstName: 'Ada', lastName: 'Admin', status: 'active', createdAt: '2026-10-01T12:00:00.000Z' };
const admin = { status: 200, body: { user: { ...person, role: 'admin' } } };
const member = { status: 200, body: { user: { ...person, role: 'user' } } };
const signedOut = { status: 401, body: { error: 'Please log in to continue.' } };

const businessCategories = { status: 200, body: { categories: [{ id: '1', name: 'Restaurant' }, { id: '2', name: 'Retail' }] } };
const eventCategories = { status: 200, body: { categories: [{ id: '10', name: 'Festival' }, { id: '11', name: 'Concert' }] } };

const business = {
  name: 'Saffron House',
  categoryId: '1',
  description: 'Tea and sweets',
  street: '1 Main St',
  city: 'Toronto',
  postalCode: 'M5V 2T6',
  phone: '416-555-0100',
  email: 'a@b.ca',
  website: '',
  hours: [{ day: 1, opens: '09:00', closes: '17:00' }],
};
const event = {
  title: 'Nowruz Gala',
  categoryId: '10',
  description: 'Celebrate',
  location: 'Hamilton',
  date: '2027-03-20',
  startTime: '18:00',
  endTime: '21:00',
  organizerName: 'Org',
  organizerContact: 'org@x.ca',
};

const publicBusiness = {
  status: 200,
  body: { business: { id: '7', name: 'Saffron House', category: 'Restaurant', description: 'Tea', street: '1 Main St', city: 'Toronto', postalCode: 'M5V 2T6', phone: '416-555-0100', email: 'a@b.ca', website: null, hours: [] } },
};
const publicEvent = {
  status: 200,
  body: { event: { id: '4', title: 'Nowruz Gala', category: 'Festival', description: 'Celebrate', location: 'Hamilton', startsAt: '2027-03-20T22:00:00.000Z', endsAt: null, organizerName: 'Org', organizerContact: 'org@x.ca', past: false } },
};

// REQ-3.8.12
describe('Edit link on the public pages', () => {
  it('is shown to an administrator on a business, and leads to the edit form', async () => {
    mockFetch(admin, publicBusiness);
    const router = renderApp('/businesses/7');

    await userEvent.click(await screen.findByRole('link', { name: 'Edit this listing' }));

    expect(router.state.location.pathname + router.state.location.search).toBe('/businesses/new?edit=7');
  });

  it('is shown to an administrator on an event, and leads to the edit form', async () => {
    mockFetch(admin, publicEvent);
    const router = renderApp('/events/4');

    await userEvent.click(await screen.findByRole('link', { name: 'Edit this event' }));

    expect(router.state.location.pathname + router.state.location.search).toBe('/events/new?edit=4');
  });

  it.each([
    ['a member', member],
    ['a visitor', signedOut],
  ])('is not shown to %s', async (_who, session) => {
    mockFetch(session, publicBusiness);
    renderApp('/businesses/7');

    await screen.findByRole('heading', { level: 1, name: 'Saffron House' });
    expect(screen.queryByRole('link', { name: 'Edit this listing' })).not.toBeInTheDocument();
  });

  it('is not shown to a member on an event', async () => {
    mockFetch(member, publicEvent);
    renderApp('/events/4');

    await screen.findByRole('heading', { level: 1, name: 'Nowruz Gala' });
    expect(screen.queryByRole('link', { name: 'Edit this event' })).not.toBeInTheDocument();
  });
});

describe('Edit a published business', () => {
  async function open(...after: { status: number; body?: object }[]) {
    const fetchMock = mockFetch(admin, businessCategories, { status: 200, body: { business } }, ...after);
    renderApp('/businesses/new?edit=7');
    await screen.findByRole('heading', { level: 1, name: 'Edit business listing' });
    await screen.findByDisplayValue('Saffron House');
    return fetchMock;
  }

  it('fills the form with the listing as it is now', async () => {
    const fetchMock = await open();

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me', '/api/categories?type=business', '/api/admin/businesses/7']);
    expect(screen.getByLabelText('City')).toHaveValue('Toronto');
    expect(screen.getByLabelText('Category')).toHaveValue('1');
    expect(screen.getByLabelText('Monday is open')).toBeChecked();
    expect(screen.getByLabelText('Tuesday is open')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeVisible();
  });

  it('saves the changes to the listing and says they are public', async () => {
    const fetchMock = await open({ status: 200, body: { business: { id: '7', name: 'Saffron House Cafe', status: 'approved' } } });

    await userEvent.clear(screen.getByLabelText('Business name'));
    await userEvent.type(screen.getByLabelText('Business name'), 'Saffron House Cafe');
    fireEvent.change(screen.getByLabelText('Monday closes'), { target: { value: '18:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Listing updated' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Saffron House Cafe has been updated');
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/businesses/7');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toMatchObject({ name: 'Saffron House Cafe', categoryId: '1', hours: [{ day: 1, opens: '09:00', closes: '18:00' }] });
    expect(screen.getByRole('link', { name: 'See the listing' })).toHaveAttribute('href', '/businesses/7');
  });

  it('checks the fields before sending', async () => {
    const fetchMock = await open();

    await userEvent.clear(screen.getByLabelText('Business name'));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/Check the fields marked below/)).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('shows the server\'s complaint about a field', async () => {
    await open({ status: 400, body: { errors: { email: 'Enter a valid email address.' } } });

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeVisible();
  });

  it('says so when the listing is not published', async () => {
    mockFetch(admin, businessCategories, { status: 404, body: { error: 'Business not found.' } });
    renderApp('/businesses/new?edit=7');

    expect(await screen.findByRole('alert')).toHaveTextContent('Only published listings can.');
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('shows the refusal to a member who opens the address', async () => {
    mockFetch(member, businessCategories, { status: 403, body: { error: 'You do not have permission to do that.' } });
    renderApp('/businesses/new?edit=7');

    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to do that.');
  });
});

describe('Edit a published event', () => {
  async function open(...after: { status: number; body?: object }[]) {
    const fetchMock = mockFetch(admin, eventCategories, { status: 200, body: { event } }, ...after);
    renderApp('/events/new?edit=4');
    await screen.findByRole('heading', { level: 1, name: 'Edit event' });
    await screen.findByDisplayValue('Nowruz Gala');
    return fetchMock;
  }

  it('fills the form with the event as it is now', async () => {
    const fetchMock = await open();

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me', '/api/categories?type=event', '/api/admin/events/4']);
    expect(screen.getByLabelText('Date')).toHaveValue('2027-03-20');
    expect(screen.getByLabelText('Start time')).toHaveValue('18:00');
    expect(screen.getByLabelText('Location')).toHaveValue('Hamilton');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeVisible();
  });

  it('saves the changes to the event and says they are public', async () => {
    const fetchMock = await open({ status: 200, body: { event: { id: '4', title: 'Nowruz Gala 2027', status: 'approved' } } });

    await userEvent.clear(screen.getByLabelText('Event name'));
    await userEvent.type(screen.getByLabelText('Event name'), 'Nowruz Gala 2027');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Event updated' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Nowruz Gala 2027 has been updated');
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/events/4');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toMatchObject({ title: 'Nowruz Gala 2027', date: '2027-03-20', startTime: '18:00' });
    expect(screen.getByRole('link', { name: 'See the event' })).toHaveAttribute('href', '/events/4');
  });

  it('checks the fields before sending', async () => {
    const fetchMock = await open();

    await userEvent.clear(screen.getByLabelText('Event name'));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/Check the fields marked below/)).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('says so when the event is not published', async () => {
    mockFetch(admin, eventCategories, { status: 404, body: { error: 'Event not found.' } });
    renderApp('/events/new?edit=4');

    expect(await screen.findByRole('alert')).toHaveTextContent('Only published events can.');
  });

  it('shows the refusal to a member who opens the address', async () => {
    mockFetch(member, eventCategories, { status: 403, body: { error: 'You do not have permission to do that.' } });
    renderApp('/events/new?edit=4');

    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to do that.');
  });
});

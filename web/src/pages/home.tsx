import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { useSession } from '../lib/session';

// The category names the business and event forms offer (the data definition in the requirements)
const BUSINESS_CATEGORIES = ['Restaurant', 'Retail', 'Services', 'Professional Services', 'Entertainment', 'Health & Wellness'];
const EVENT_CATEGORIES = ['Festival', 'Workshop', 'Celebration', 'Educational', 'Social Gathering'];

const categoryLink = (path: string, category: string) => `${path}?${new URLSearchParams({ category })}`;

// A line drawing for a feature card. Decorative: the heading next to it says the same thing
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="feature__icon"
      aria-hidden="true"
      focusable="false"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round">
      {children}
    </svg>
  );
}

// REQ-4.4.3 the same headings, cards and buttons as the other pages. Every section has its own heading, so a screen
// reader can jump between them (REQ-4.3.3). Nothing here is loaded from the API: the page opens at once (REQ-4.5.2).
export function HomePage() {
  const { state } = useSession();
  const signedIn = state.status === 'signedIn';

  return (
    <>
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__text">
          <p className="eyebrow">The Iranian community in Southern Ontario</p>
          <h1 id="home-title">LittleIran</h1>
          <p className="lead">Discover Iranian businesses, events and community across Southern Ontario.</p>
          <p className="home-hero__actions">
            <Link to="/businesses" className="button">
              Browse businesses
            </Link>
            <Link to="/events" className="button button--outline">
              Browse events
            </Link>
            <Link to="/forum" className="button button--outline">
              Join the forum
            </Link>
          </p>
        </div>
        <img className="home-hero__logo" src="/icon.png" alt="" width={200} height={200} />
      </section>

      <section className="home-section" aria-labelledby="home-features">
        <h2 id="home-features">Everything the community needs, in one place</h2>
        <ul className="card-grid">
          <li>
            <article className="card feature">
              <Icon>
                <path d="M3 9l1.5-5h15L21 9" />
                <path d="M4 9v11h16V9" />
                <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
                <path d="M10 20v-6h4v6" />
              </Icon>
              <h3>
                <Link to="/businesses">Business directory</Link>
              </h3>
              <p>Find Iranian-owned restaurants, shops and services near you, with addresses, hours and contact details.</p>
            </article>
          </li>
          <li>
            <article className="card feature">
              <Icon>
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
                <path d="M8 15h.01M12 15h.01M16 15h.01" />
              </Icon>
              <h3>
                <Link to="/events">Cultural events</Link>
              </h3>
              <p>See what is coming up, from festivals and celebrations to workshops and social gatherings.</p>
            </article>
          </li>
          <li>
            <article className="card feature">
              <Icon>
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z" />
                <path d="M8.5 11h7M8.5 14h4" />
              </Icon>
              <h3>
                <Link to="/forum">Community forum</Link>
              </h3>
              <p>Ask questions, share recommendations and plan together with people who know the area.</p>
            </article>
          </li>
        </ul>
      </section>

      <section className="home-section" aria-labelledby="home-categories">
        <h2 id="home-categories">Browse by category</h2>
        <h3>Businesses</h3>
        <ul className="tag-list" aria-label="Business categories">
          {BUSINESS_CATEGORIES.map((category) => (
            <li key={category}>
              <Link className="tag" to={categoryLink('/businesses', category)}>
                {category}
              </Link>
            </li>
          ))}
        </ul>
        <h3>Events</h3>
        <ul className="tag-list" aria-label="Event categories">
          {EVENT_CATEGORIES.map((category) => (
            <li key={category}>
              <Link className="tag" to={categoryLink('/events', category)}>
                {category}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section" aria-labelledby="home-how">
        <h2 id="home-how">Add to the community</h2>
        <ol className="steps">
          <li className="step">
            <h3>Create an account</h3>
            <p>It is free and takes a minute. Browsing never needs one.</p>
          </li>
          <li className="step">
            <h3>Share a business or an event</h3>
            <p>Tell the community about a business you know or an event you are organising.</p>
          </li>
          <li className="step">
            <h3>We review it</h3>
            <p>An administrator checks every submission before it is published, and tells you if it needs changes.</p>
          </li>
        </ol>
      </section>

      <section className="home-cta" aria-labelledby="home-join">
        {signedIn ? (
          <>
            <h2 id="home-join">Have something to share?</h2>
            <p>Add a business or an event for the community to find.</p>
            <p className="home-cta__actions">
              <Link to="/businesses/new" className="button">
                Add a business
              </Link>
              <Link to="/events/new" className="button button--outline">
                Add an event
              </Link>
            </p>
          </>
        ) : (
          <>
            <h2 id="home-join">Become part of LittleIran</h2>
            <p>Create an account to share businesses and events and to join the conversation.</p>
            <p className="home-cta__actions">
              <Link to="/register" className="button">
                Create an account
              </Link>
              <Link to="/login" className="button button--outline">
                I already have an account
              </Link>
            </p>
          </>
        )}
      </section>
    </>
  );
}

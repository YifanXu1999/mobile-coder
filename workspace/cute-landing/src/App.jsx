import './App.css'

const features = [
  {
    title: 'Fast Little Flows',
    description:
      'Sketch ideas, collect feedback, and ship updates in one cozy workflow.',
  },
  {
    title: 'Cute Component Packs',
    description:
      'Start from polished UI blocks designed to feel warm, bright, and personal.',
  },
  {
    title: 'Share-Ready Pages',
    description:
      'Export launch pages that look delightful on phones, tablets, and desktops.',
  },
]

const stats = [
  { label: 'Happy Teams', value: '2.4k+' },
  { label: 'Launches This Month', value: '410' },
  { label: 'Avg. Setup Time', value: '12 min' },
]

function App() {
  return (
    <div className="page">
      <div className="bg-orb orb-one" aria-hidden="true" />
      <div className="bg-orb orb-two" aria-hidden="true" />

      <header className="topbar">
        <a className="brand" href="/">
          SnuggleLaunch
        </a>
        <nav className="links">
          <a href="#features">Features</a>
          <a href="#stories">Stories</a>
          <a href="#start">Get Started</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="pill">Built for tiny teams with big ideas</p>
            <h1>Launch your next product with cheerful confidence.</h1>
            <p className="lead">
              SnuggleLaunch helps makers design, publish, and celebrate a new
              release with a landing page people actually remember.
            </p>
            <div className="actions">
              <button type="button">Start Free</button>
              <a href="#features">See How It Works</a>
            </div>
          </div>

          <aside className="hero-card" id="stories">
            <p className="card-title">This week from our creators</p>
            <h2>Milo&apos;s tea studio reached 8k visits in 3 days.</h2>
            <p>
              The team used one template, swapped in custom photos, and
              published before lunch.
            </p>
            <div className="tag-row">
              <span>Simple setup</span>
              <span>Phone friendly</span>
              <span>Fast publish</span>
            </div>
          </aside>
        </section>

        <section className="stats" aria-label="Product highlights">
          {stats.map((item) => (
            <article key={item.label}>
              <h3>{item.value}</h3>
              <p>{item.label}</p>
            </article>
          ))}
        </section>

        <section className="features" id="features">
          {features.map((feature, index) => (
            <article key={feature.title} style={{ '--i': index }}>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </section>

        <section className="cta" id="start">
          <div>
            <p className="pill">Ready to ship?</p>
            <h2>Your next launch page can be live in minutes.</h2>
          </div>
          <button type="button">Create My Page</button>
        </section>
      </main>
    </div>
  )
}

export default App

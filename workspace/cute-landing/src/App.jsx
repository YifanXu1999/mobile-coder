import './App.css'

const features = [
  {
    title: 'Drag In Story Blocks',
    description:
      'Arrange gallery, pricing, FAQ, and CTA blocks without touching code.',
  },
  {
    title: 'Auto-Cute Color Pairing',
    description:
      'Pick one accent and we generate a balanced palette for every section.',
  },
  {
    title: 'One-Tap Mobile Polish',
    description:
      'Button sizes, spacing, and image crops adapt for smaller screens instantly.',
  },
  {
    title: 'Built-In Waitlist',
    description:
      'Collect emails and send launch updates from one calm dashboard.',
  },
]

const workflow = [
  {
    step: '01',
    title: 'Pick A Mood',
    text: 'Choose a cozy visual theme and set your brand voice in a few clicks.',
  },
  {
    step: '02',
    title: 'Drop In Content',
    text: 'Paste your copy, drag photos, and rearrange sections live.',
  },
  {
    step: '03',
    title: 'Share Everywhere',
    text: 'Publish to a custom URL and track visits from launch day onward.',
  },
]

const stats = [
  { label: 'Mini Brands Live', value: '3,240+' },
  { label: 'Avg. Build Time', value: '18 min' },
  { label: 'Mobile Conversion Lift', value: '+34%' },
]

const plans = [
  {
    name: 'Petal',
    price: '$0',
    detail: 'Perfect for first launches',
    perks: ['1 published page', 'Basic analytics', 'Waitlist form'],
  },
  {
    name: 'Bloom',
    price: '$19',
    detail: 'For teams shipping often',
    perks: ['Unlimited pages', 'A/B hero tests', 'Custom domain + email sync'],
    featured: true,
  },
]

function App() {
  return (
    <div className="page" id="top">
      <div className="bg-orb orb-one" aria-hidden="true" />
      <div className="bg-orb orb-two" aria-hidden="true" />
      <div className="bg-orb orb-three" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="topbar">
        <a className="brand" href="/">
          HoneyBloom
        </a>
        <nav className="links">
          <a href="#features">Features</a>
          <a href="#stories">Stories</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <button type="button" className="ghost-btn">
          Book Demo
        </button>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="pill">Spring 2026 launch kit</p>
            <h1>Build a cute landing page people remember after one scroll.</h1>
            <p className="lead">
              HoneyBloom gives small teams an expressive, playful website
              starter so every launch feels polished from day one.
            </p>
            <div className="hero-actions">
              <button type="button">Start Free</button>
              <a href="#features">Explore Features</a>
            </div>
            <ul className="hero-proof" aria-label="Quick proof points">
              <li>No-code editor</li>
              <li>Fast mobile polish</li>
              <li>Built-in signup flows</li>
            </ul>
          </div>

          <aside className="hero-card">
            <p className="card-title">Today&apos;s featured launch</p>
            <h2>Cloudberry Studio sold out its first drop in 48 hours.</h2>
            <p>
              They switched to a story-led page layout and got more signups
              before the first social post finished rolling out.
            </p>
            <div className="meter-wrap" aria-label="Launch metrics">
              <div className="meter-row">
                <span>Email capture</span>
                <strong>92%</strong>
              </div>
              <div className="meter">
                <span style={{ width: '92%' }} />
              </div>
              <div className="meter-row">
                <span>Mobile readability</span>
                <strong>98%</strong>
              </div>
              <div className="meter">
                <span style={{ width: '98%' }} />
              </div>
            </div>
          </aside>
        </section>

        <section className="trust" aria-label="Used by fast-moving teams">
          <p>Trusted by makers at</p>
          <div>
            <span>Northwind</span>
            <span>Rivet Club</span>
            <span>Moss &amp; Co.</span>
            <span>Brightline</span>
          </div>
        </section>

        <section className="stats" aria-label="Product highlights" id="stories">
          {stats.map((item) => (
            <article key={item.label}>
              <h3>{item.value}</h3>
              <p>{item.label}</p>
            </article>
          ))}
        </section>

        <section className="features" id="features">
          {features.map((feature, index) => (
            <article
              key={feature.title}
              style={{ '--delay': `${index * 100}ms` }}
            >
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </section>

        <section className="workflow" aria-label="How it works">
          {workflow.map((item, index) => (
            <article key={item.title} style={{ '--delay': `${index * 120}ms` }}>
              <p className="workflow-step">{item.step}</p>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </section>

        <section className="pricing" id="pricing">
          <div className="pricing-intro">
            <p className="pill">Simple pricing</p>
            <h2>Start free, upgrade only when you grow.</h2>
          </div>
          <div className="pricing-grid">
            {plans.map((plan) => (
              <article
                key={plan.name}
                className={plan.featured ? 'plan featured' : 'plan'}
              >
                <p className="plan-name">{plan.name}</p>
                <p className="plan-price">
                  {plan.price}
                  <span>/month</span>
                </p>
                <p className="plan-detail">{plan.detail}</p>
                <ul>
                  {plan.perks.map((perk) => (
                    <li key={perk}>{perk}</li>
                  ))}
                </ul>
                <button type="button">
                  {plan.featured ? 'Pick Bloom' : 'Try Petal'}
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="cta" id="start">
          <div>
            <p className="pill">Ready to launch?</p>
            <h2>Your first cute page can go live before your next coffee break.</h2>
          </div>
          <button type="button">Create My Landing Page</button>
        </section>
      </main>

      <footer className="footer">
        <p>HoneyBloom Studio</p>
        <a href="#top">Back to top</a>
      </footer>
    </div>
  )
}

export default App

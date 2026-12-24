import type React from "react";
import { Link } from "react-router-dom";
import { api, int } from "../api";
import { useLoad } from "../components/ui";
import { SectionLink, useReveal } from "../components/motion";
import { BANDS, DEFAULT_GRID, SHORT_BANDS } from "../bands";

// Shades of the one blue for the need grid, picked so every number on them passes WCAG AA.
const TINT: Record<number, string> = { 1: "#dfe6fa", 2: "#b7c6f3", 3: "#8ea6ec", 4: "#5c80e3", 5: "#1d4ed8" };
const GRID: [string, number[]][] = BANDS.map(([k]) => [SHORT_BANDS[k], ["lower", "some", "high"].map((l) => DEFAULT_GRID[k][l])]);

function HostelArt() {
  const win = (x0: number, y0: number, cols: number, rows: number, lit: string[]) => {
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = lit.includes(`${c},${r}`);
      out.push(<rect key={`${x0}-${c}-${r}`} x={x0 + c * 58} y={y0 + r * 40} width={36} height={24} rx={2} fill={on ? "#1d4ed8" : "#e8eefc"} />);
    }
    return out;
  };
  return (
    <svg className="lp-art" viewBox="0 0 520 560" aria-hidden="true">
      <g fill="#ffffff"><rect x="40" y="70" width="110" height="26" rx="13" /><circle cx="82" cy="70" r="20" /><rect x="360" y="48" width="120" height="26" rx="13" /><circle cx="404" cy="48" r="22" /></g>
      <g fill="none" stroke="#0b0d10" strokeWidth="2" strokeLinejoin="round">
        <rect x="12" y="214" width="196" height="306" fill="#ffffff" /><rect x="4" y="200" width="212" height="16" fill="#e8eefc" />
        {win(30, 234, 3, 6, ["0,1", "2,3", "1,5"])}
        <rect x="88" y="472" width="44" height="48" fill="#e8eefc" />
        <rect x="312" y="150" width="196" height="370" fill="#ffffff" /><rect x="304" y="136" width="212" height="16" fill="#e8eefc" />
        {win(330, 170, 3, 8, ["2,0", "0,2", "1,4", "2,6"])}
        <rect x="388" y="472" width="44" height="48" fill="#e8eefc" />
        <path d="M250 520V478" /><circle cx="250" cy="452" r="26" fill="#dcdfe3" />
        <path d="M284 520V492" /><circle cx="284" cy="474" r="18" fill="#dcdfe3" />
      </g>
      <rect x="0" y="520" width="520" height="40" fill="#e9ebee" /><path d="M0 520H520" stroke="#0b0d10" strokeWidth="2" />
    </svg>
  );
}

function PhoneResult() {
  return (
    <div className="lp-phone" role="img" aria-label="Sample student result: a bed offered in Moremi Hall, with the reasons for it">
      <div className="lp-screen">
        <div className="lp-bar"><span>9:41</span><span>HAOS</span></div>
        <b className="lp-screen-title">Your hostel result</b>
        <span className="badge good" style={{ alignSelf: "flex-start" }}>Bed offered</span>
        <div className="lp-room"><b>Moremi Hall</b><span>Block B, room 204, bed 3</span></div>
        <ul className="lp-why">
          <li>You met the academic threshold</li>
          <li>Over two hours from Akoka with high need: <span className="stub">4</span> entries</li>
          <li>You came <span className="stub">1,857</span> in the draw for 4,612 beds for women</li>
        </ul>
        <div className="lp-pay">Accept and pay</div>
      </div>
    </div>
  );
}

function Waffle({ beds, applicants, who }: { beds: number; applicants: number; who: string }) {
  const lit = Math.round((beds / applicants) * 100);
  return (
    <figure className="lp-waffle-fig">
      <div className="lp-waffle" role="img" aria-label={`Of every 100 ${who.toLowerCase()} who apply, about ${lit} get a bed`}>
        {Array.from({ length: 100 }, (_, i) => <i key={i} className={i < lit ? "on" : ""} style={i < lit ? ({ "--i": i } as React.CSSProperties) : undefined} />)}
      </div>
      <figcaption><b>{who}</b> <span className="stub">{lit}</span> in 100<br /><span className="small muted">{int(beds)} beds, {int(applicants)} applicants</span></figcaption>
    </figure>
  );
}

function DrawOrder() {
  // Proportions from the sample session: 7,700 open beds, so 77 reps beds, 7,623 general beds, 3,850 squatter places
  // and about 16,000 waiting.
  const parts = [
    { key: "reps", label: "Reps pool", n: 77, note: "1% of beds, drawn among course reps" },
    { key: "beds", label: "Beds", n: 7623, note: "general beds, filled in draw order" },
    { key: "squat", label: "Squatter places", n: 4000, note: "registered, first in line for freed beds" },
    { key: "wait", label: "Waiting list", n: 17000, note: "in draw order, after the squatters" },
  ];
  const total = parts.reduce((s, p) => s + p.n, 0);
  return (
    <figure className="lp-order" data-reveal aria-label="One draw order: the reps pool first, then beds, then squatter places, then the waiting list">
      <div className="lp-order-ends small"><span>First in the draw</span><span>Last</span></div>
      <div className="lp-order-bar" aria-hidden="true">
        {parts.map((p) => <span key={p.key} className={`seg-${p.key}`} style={{ flexGrow: p.n / total }} />)}
      </div>
      <ul className="lp-order-key">
        {parts.map((p) => (
          <li key={p.key}><i className={`seg-${p.key}`} aria-hidden="true" /><b>{p.label}</b><span className="mono">{int(p.n)}{p.key === "wait" ? " or so" : ""}</span><span className="small">{p.note}</span></li>
        ))}
      </ul>
    </figure>
  );
}

function Header() {
  return (
    <header className="lp-header">
      <div className="lp-wrap lp-header-row">
        <Link to="/" className="brand" aria-label="HAOS home"><b>HAOS</b></Link>
        <nav className="lp-nav" aria-label="Main">
          <SectionLink to="what">What we do</SectionLink>
          <SectionLink to="how">How it works</SectionLink>
          <Link to="/public" className="lp-hide-s">Public record</Link>
          <Link to="/login" className="btn">Sign in</Link>
        </nav>
      </div>
    </header>
  );
}

function Footer({ stage }: { stage?: string }) {
  const stageText = stage === "allocated" ? "allocated; offers are out" : stage === "policy_frozen" ? "policy frozen, draw pending" : "applications open";
  return (
    <footer className="lp-footer">
      <div className="lp-wrap lp-footer-grid">
        <div className="lp-footer-lead">
          <b className="lp-wordmark">HAOS</b>
          <p>Hostel Allocation and Occupancy System. Beds go by need, every result can be checked, and each bed stays with the student it was given to.</p>
          <p className="small"><Link to="/public">This session: {stageText}</Link></p>
        </div>
        <nav aria-label="The platform">
          <h3>The platform</h3>
          <ul><li><SectionLink to="what">What we do</SectionLink></li><li><SectionLink to="how">How it works</SectionLink></li><li><SectionLink to="who">Who it serves</SectionLink></li><li><Link to="/public">Public record</Link></li></ul>
        </nav>
        <nav aria-label="Use it">
          <h3>Use it</h3>
          <ul><li><Link to="/login">Sign in</Link></li><li><Link to="/register">Create a test student</Link></li><li><Link to="/student">Student portal</Link></li><li><Link to="/hall">Hall desk</Link></li><li><Link to="/admin">Student Affairs console</Link></li></ul>
        </nav>
        <nav aria-label="Project">
          <h3>Project</h3>
          <ul>
            <li><a href="https://github.com/xisvar/haos/blob/v3/docs/DESIGN.md" target="_blank" rel="noreferrer">Design document</a></li>
            <li><a href="https://github.com/xisvar/haos/tree/v3" target="_blank" rel="noreferrer">Source code</a></li>
          </ul>
        </nav>
      </div>
      <div className="lp-wrap lp-footer-base small">
        <span>Akoka halls, fees and bed totals from UNILAG and news reports. Most hall capacities are estimates, every student is invented, and travel times are placeholders until they are measured.</span>
        <span>Independent project, not affiliated with any university. Built in Lagos.</span>
      </div>
    </footer>
  );
}

export default function Home() {
  const { data } = useLoad(() => api("/api/public/summary"));
  const bg = data?.by_gender ?? { F: { beds: 4612, applicants: 18480 }, M: { beds: 3088, applicants: 16520 } };
  const beds = bg.F.beds + bg.M.beds;
  const applicants = bg.F.applicants + bg.M.applicants;
  const per100 = Math.round((beds / applicants) * 100);
  useReveal();
  return (
    <div className="lp">
      <Header />
      <main>
        <section className="lp-hero lp-wrap">
          <div className="lp-hero-text">
            <h1>Hostel beds should go to the students who need them most.</h1>
            <p className="lp-lede">HAOS replaces the random hostel ballot with a draw weighted by need, explains every result to the student who got it, and checks that each bed is slept in by the person it was given to.</p>
            <div className="row lp-actions">
              <Link to="/register" className="btn primary">Create a test student</Link>
              <SectionLink to="how">See how it works</SectionLink>
            </div>
            <p className="small muted">Or <Link to="/login">sign in</Link> with a test account: every sign in page lists them.</p>
          </div>
          <figure className="lp-stage">
            <HostelArt />
            <PhoneResult />
            <figcaption className="small muted">Sample student screen with invented details</figcaption>
          </figure>
        </section>

        <section className="lp-band">
          <div className="lp-wrap lp-problem" data-reveal>
            <div>
              <h2><span className="stub">{int(beds)}</span> beds for <span className="stub">{int(applicants)}</span> applicants</h2>
              <p>Out of every 100 students who apply, about {per100} get a bed. No allocation method changes that number. What a method decides is which {per100}.</p>
              <p>The odds also differ by gender. UNILAG has 5,123 public undergraduate beds for women and 3,088 for men, so a man is less likely to get a bed than a woman before any rule is applied. HAOS runs a separate draw for each.</p>
              <p>Under the ballot the rest is luck. A student who lives fifteen minutes from Akoka has the same chance as one whose family is in Kano, and a bed that costs ₦80,000 a session is resold for ₦240,000 to ₦300,000, out of reach of the students who need it most.</p>
            </div>
            <div className="lp-waffles">
              <Waffle beds={bg.F.beds} applicants={bg.F.applicants} who="Women" />
              <Waffle beds={bg.M.beds} applicants={bg.M.applicants} who="Men" />
              <p className="small muted">Each square is one applicant in a hundred. Blue squares get a bed. Honours Hall is closed this session, so its 511 beds are not counted.</p>
            </div>
          </div>
        </section>

        <section id="what" className="lp-wrap lp-section">
          <h2 className="lp-h2" data-reveal>What HAOS does</h2>
          <div className="lp-feature lp-feature-wide" data-reveal>
            <div>
              <h3>Need decides who gets a bed</h3>
              <p>Returning students must meet an academic threshold; new entrants count as meeting it. After that, the peak travel time from their term address to the Akoka gate and their financial need set how many entries they hold in one draw. A confirmed welfare case adds one more. More entries give better odds, never a guarantee, so nobody is shut out by luck alone and nobody is promised a bed.</p>
              <p className="small muted">The grid is policy, set by Student Affairs each session and published before applications close.</p>
            </div>
            <div className="lp-grid-visual" role="table" aria-label="Entries in the draw by travel time and financial need">
              <div role="row" className="lp-grid-row lp-grid-head"><span role="columnheader">Peak travel to Akoka</span><span role="columnheader">Lower need</span><span role="columnheader">Some need</span><span role="columnheader">High need</span></div>
              {GRID.map(([label, cells]) => (
                <div role="row" className="lp-grid-row" key={label}>
                  <span role="rowheader">{label}</span>
                  {cells.map((n, i) => <span role="cell" key={i} className="lp-cell" style={{ background: TINT[n], color: n >= 5 ? "#ffffff" : "#0b0d10" }}>{n}</span>)}
                </div>
              ))}
            </div>
          </div>

          <div className="lp-feature-pair">
            <div className="lp-feature" data-reveal>
              <h3>Every bed stays with its student</h3>
              <p>The student shows a bed tag at the hall desk and the officer checks their face against their ID. Rooms are checked at random through the session. A student who no longer needs a bed can hand it back for a part refund, and every freed bed goes straight to the next student in line.</p>
              <div className="bedtag lp-tag" aria-label="Sample bed tag">
                <div className="small">Show this at the hall desk</div>
                <div className="hall">Moremi Hall</div>
                <div className="where">Block B, room 204, bed 3</div>
                <div className="code">KD7Q2M</div>
                <div className="who"><span>Kemi Adebayo</span><span>990000002</span></div>
              </div>
            </div>
            <div className="lp-feature lp-feature-tall" data-reveal style={{ "--d": "80ms" } as React.CSSProperties}>
              <h3>Anyone can check a result</h3>
              <p>The rules and a fingerprint of the draw’s secret seed are published before applications close, so nothing can be changed after the fact. Any student can recompute their own ticket and place in the draw in their browser.</p>
              <div className="lp-check" aria-label="Sample ticket check">
                <span className="small muted">Published seed fingerprint</span>
                <span className="hash">42e28ebd53c7e74b4f818f8a63638d8109a0016068f4c49ba411f07fc55f5eed</span>
                <span className="small muted">Your ticket</span>
                <span className="hash">957a29ad0537e50109ccb519a26693fa25c2c4a9bcfea0ea4098ad651717305c</span>
                <span className="notice good">Match. Your place came from the published seed and your draw ID alone.</span>
              </div>
            </div>
          </div>
        </section>

        <section id="how" className="lp-band">
          <div className="lp-wrap lp-section">
            <h2 className="lp-h2" data-reveal>How a session works</h2>
            <p className="lp-intro" data-reveal>Every eligible student is placed in one order by the weighted draw. Places are then given down that order, so the same list decides beds, squatter places and the waiting list.</p>
            <DrawOrder />
            <ol className="lp-steps" data-reveal>
              <li><b>Rules are frozen.</b> Student Affairs compares policies on the applicants, freezes one, and publishes it with a fingerprint of the secret seed.</li>
              <li><b>Students apply.</b> They rank the halls they would accept and check the records used about them: CGPA, term address, financial need.</li>
              <li><b>Gates are checked.</b> Course registration and, for returning students, the academic threshold.</li>
              <li><b>Entries are set.</b> The need grid gives each eligible student between one and five entries.</li>
              <li><b>The draw runs.</b> A small reps pool fills first, then the beds, then registered squatter places. Each student gets their highest ranked hall still open, in draw order.</li>
              <li><b>Beds are taken up.</b> Students accept and pay, then check in with their bed tag. Unpaid offers lapse, and every freed bed goes to the first squatter in line.</li>
            </ol>
          </div>
        </section>

        <section id="who" className="lp-wrap lp-section">
          <h2 className="lp-h2" data-reveal>Who it serves</h2>
          <div className="lp-who" data-reveal>
            <Link to="/student" className="lp-who-row lp-who-main">
              <b>Students</b>
              <span>Apply on a phone, see exactly how your result was decided, accept or hand back a bed, and report a wrong record.</span>
              <ol className="lp-explain" aria-label="Sample explanation a student sees">
                <li><b>Eligibility.</b> You passed every gate, including the academic threshold.</li>
                <li><b>Need.</b> Term address: Ikorodu, about 135 minutes from Akoka at peak. Financial need: high. That gives you <span className="stub">4</span> entries.</li>
                <li><b>Draw.</b> You came <span className="stub">1,857</span> among 13,493 eligible women for 4,612 beds.</li>
                <li><b>Result.</b> A bed in Makama Bida Hall, your first choice.</li>
              </ol>
              <span className="lp-go">Student portal</span>
            </Link>
            <Link to="/admin" className="lp-who-row">
              <b>Student Affairs</b>
              <span>Compare policies on the same applicants, freeze one, run the draw, and follow every offer, freed bed and case.</span>
              <span className="lp-go">Console</span>
            </Link>
            <Link to="/hall" className="lp-who-row">
              <b>Hall officers</b>
              <span>Check arrivals against the bed tag and record the room checks the system assigns.</span>
              <span className="lp-go">Hall desk</span>
            </Link>
            <Link to="/public" className="lp-who-row">
              <b>Anyone</b>
              <span>Read the frozen rules, the draw’s fingerprints and outcomes by group, and check any ticket.</span>
              <span className="lp-go">Public record</span>
            </Link>
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <div className="lp-try" data-reveal>
            <div>
              <h2>Run a whole session in ten minutes</h2>
              <p>Create a student with the records you choose, apply, then sign in to the console, freeze a policy and run the draw. Come back as the student to see the result and the reasons for it.</p>
            </div>
            <div className="row">
              <Link to="/register" className="btn primary">Create a test student</Link>
              <Link to="/login" className="btn">Sign in</Link>
            </div>
          </div>
        </section>
      </main>
      <Footer stage={data?.stage} />
    </div>
  );
}

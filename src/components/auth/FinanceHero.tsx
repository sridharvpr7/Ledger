import { useRef } from 'react';
import { ArrowDownRight, ArrowUpRight, Bell, Crosshair, LockKeyhole, PiggyBank, RefreshCw, Wallet } from 'lucide-react';
import { ExpensaLogo } from '../ui/Logo';

const metrics = [
  { title: 'Total Balance', value: '₹1,24,580', change: '+12.5%', icon: Wallet, tone: 'violet', points: '0,32 12,28 22,30 34,19 45,22 57,12 69,16 82,5 94,9 108,2' },
  { title: 'Monthly Savings', value: '₹18,750', change: '+8.2%', icon: PiggyBank, tone: 'green', points: '0,33 12,29 24,30 35,24 45,26 56,15 69,19 82,10 95,12 108,3' },
  { title: 'Monthly Expenses', value: '₹42,320', change: '-6.1%', icon: ArrowDownRight, tone: 'rose', points: '0,5 12,9 24,7 35,15 46,13 57,21 69,18 82,27 94,24 108,33' },
  { title: 'Goal Progress', value: '75%', change: 'On track', icon: Crosshair, tone: 'violet', points: '0,32 12,29 24,25 36,26 48,20 60,17 72,18 84,10 96,8 108,3' },
];

export function FinanceHero() {
  const hero = useRef<HTMLElement>(null);
  return (
    <section ref={hero} className="finance-hero" aria-label="EXPENSA financial overview"
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || !hero.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const rect = hero.current.getBoundingClientRect();
        hero.current.style.setProperty('--mx', `${((e.clientX - rect.left) / rect.width - .5) * 12}px`);
        hero.current.style.setProperty('--my', `${((e.clientY - rect.top) / rect.height - .5) * 12}px`);
      }} onPointerLeave={() => { hero.current?.style.setProperty('--mx', '0px'); hero.current?.style.setProperty('--my', '0px'); }}>
      <div className="hero-brand">
        <ExpensaLogo size={72} compact className="hero-logo" />
        <div><div className="hero-wordmark">EXPENSA</div><p>Every Rupee, Smarter.</p></div>
      </div>
      <div className="finance-metrics">
        {metrics.map(({ title, value, change, icon: Icon, tone, points }, i) => (
          <article key={title} className={`finance-metric metric-${tone}`} style={{ animationDelay: `${.55 + i * .12}s` }}>
            <div className="metric-top"><span className="metric-icon"><Icon size={19} /></span><span className="metric-title">{title}</span></div>
            <div className="metric-value">{value}</div>
            <div className="metric-bottom"><span className="metric-change">{i < 2 && <ArrowUpRight size={13} />}{change}</span>
              <svg viewBox="0 0 108 38" aria-hidden="true" className="metric-chart"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
          </article>
        ))}
      </div>
      <div className="finance-art" aria-hidden="true">
        <div className="art-ring ring-outer" /><div className="art-ring ring-inner" />
        <div className="art-platform" />
        <div className="art-bars">{[32, 53, 43, 74, 94, 65].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
        <div className="art-phone"><span className="phone-speaker" /><span className="phone-label">Portfolio</span><strong>₹</strong><svg viewBox="0 0 100 45"><path d="M2 39 L20 30 L34 33 L48 18 L60 22 L76 10 L98 3" fill="none" stroke="#c7a8ff" strokeWidth="2.5" /></svg></div>
        <div className="art-rupee">₹</div>
      </div>
      <div className="hero-features">
        <span><LockKeyhole size={17} />Secure &amp; Private</span>
        <span><RefreshCw size={17} />Sync Across Devices</span>
        <span><Bell size={17} />Smart Reminders</span>
      </div>
    </section>
  );
}

import { Link } from 'react-router-dom';

export const LogoMark = ({ size = 32 }) => (
  <span className="logo-mark" style={{ width: size, height: size }}>
    <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 3v12h9" /></svg>
  </span>
);

export default function Logo({ to = '/' }) {
  return <Link to={to} className="logo" aria-label="Lumina home"><LogoMark /><span>Lumina</span></Link>;
}

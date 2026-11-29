import { useEffect, useState } from 'react';
import { Routes, Route, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { api } from './api';
import { wsClient } from './ws';
import { Toast } from './components/ui';
import type { User } from './types';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import NewCrawl from './pages/NewCrawl';
import CrawlMonitor from './pages/CrawlMonitor';
import SnapshotDetail from './pages/SnapshotDetail';
import AssetBrowser from './pages/AssetBrowser';
import ProxyManager from './pages/ProxyManager';
import BrowserSessions from './pages/BrowserSessions';
import Settings from './pages/Settings';

const NAV = [
  { section: 'Platform' },
  { to: '/', label: 'Dashboard', icon: '▦' },
  { to: '/projects', label: 'Projects', icon: '▣' },
  { section: 'Crawling' },
  { to: '/crawls', label: 'Crawl Monitor', icon: '◉' },
  { section: 'Infrastructure' },
  { to: '/proxies', label: 'Proxies', icon: '⇄' },
  { to: '/browser', label: 'Browser Sessions', icon: 'chromium' },
  { section: 'System' },
  { to: '/settings', label: 'Settings', icon: '⚙' },
];

function Sidebar({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <aside className="sidebar">
      <div className="brand">WEBSITE <span>CLOSER</span></div>
      {NAV.map((n, i) =>
        n.section ? (
          <div key={i} className="nav-section">{n.section}</div>
        ) : (
          <NavLink key={n.to} to={n.to!} end={n.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <span style={{ width: 16, textAlign: 'center' }}>{n.icon}</span>
            <span className="nav-label">{n.label}</span>
          </NavLink>
        ),
      )}
      <div style={{ flex: 1 }} />
      <div className="nav-item" style={{ cursor: 'default' }}>
        <span>◉</span>
        <span className="nav-label">{user.username} · {user.role}</span>
      </div>
      <a className="nav-item" onClick={onLogout} href="#"><span>⏻</span><span className="nav-label">Sign out</span></a>
    </aside>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const nav = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    api.me().then(r => setUser(r.user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  useEffect(() => { wsClient.connect(); }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (loading) return <div className="login-wrap"><span className="spinner" /></div>;
  if (!user) return <Login onLogin={u => { setUser(u); nav('/'); }} setToast={setToast} />;

  const logout = async () => {
    try { await api.logout(); } catch { /* ignore */ }
    setUser(null);
  };

  return (
    <div className="app-shell">
      <Sidebar user={user} onLogout={logout} />
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard setToast={setToast} />} />
          <Route path="/projects" element={<Projects setToast={setToast} />} />
          <Route path="/projects/:id" element={<ProjectDetail setToast={setToast} />} />
          <Route path="/projects/:id/crawl" element={<NewCrawl setToast={setToast} />} />
          <Route path="/crawls" element={<CrawlMonitor listMode setToast={setToast} />} />
          <Route path="/crawls/:id" element={<CrawlMonitor setToast={setToast} />} />
          <Route path="/snapshots/:id" element={<SnapshotDetail setToast={setToast} />} />
          <Route path="/snapshots/:id/assets" element={<AssetBrowser setToast={setToast} />} />
          <Route path="/proxies" element={<ProxyManager setToast={setToast} />} />
          <Route path="/browser" element={<BrowserSessions setToast={setToast} />} />
          <Route path="/settings" element={<Settings user={user} setToast={setToast} />} />
          <Route path="/login" element={<Login onLogin={u => { setUser(u); nav('/'); }} setToast={setToast} />} />
          <Route path="*" element={<div className="empty">Page not found — <a href="/">return to dashboard</a></div>} />
        </Routes>
      </main>
      <Toast message={toast} />
    </div>
  );
}

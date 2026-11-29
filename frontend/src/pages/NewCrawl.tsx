import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Card, Field, Switch, Badge, Modal, Empty } from '../components/ui';
import type { CrawlConfig, Project, Proxy } from '../types';

// New Crawl Wizard (spec §29): 7 steps.
const STEPS = ['Target', 'Crawl Rules', 'Resources', 'Browser', 'Network', 'Advanced', 'Review'];

const DEFAULT_CONFIG: CrawlConfig = {
  maxDepth: 3, maxPages: 500, maxAssets: 20000, maxBytes: 2 * 1024 * 1024 * 1024,
  maxFileSize: 100 * 1024 * 1024, maxDurationSeconds: 3600, maxRedirects: 10,
  followExternalLinks: false, maxExternalDomains: 0, followRedirects: true,
  resources: { html: true, css: true, javascript: true, images: true, fonts: true, svg: true, media: true },
  enableJavaScript: true, browser: 'Chromium', viewport: { width: 1920, height: 1080 },
  proxyId: null, minDelayMs: 500, maxDelayMs: 1500,
  perHostConcurrency: 2, concurrency: 8,
  includePatterns: [], excludePatterns: [],
  customHeaders: {}, cookies: [],
  robotsMode: 'RESPECT_ROBOTS', timeoutMs: 30000, maxRetries: 3,
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 WebsiteCloser/1.0',
  customDataAttrs: [], allowPrivateNetworks: false,
};

const RES_LABELS: Array<[keyof CrawlConfig['resources'], string]> = [
  ['html', 'HTML'], ['css', 'CSS'], ['javascript', 'JavaScript'], ['images', 'Images'],
  ['fonts', 'Fonts'], ['svg', 'SVG'], ['media', 'Media'],
];

export default function NewCrawl({ setToast }: { setToast: (m: string) => void }) {
  const { id: projectId } = useParams();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [project, setProject] = useState<Project | null>(null);
  const [proxies, setProxies] = useState<Proxy[]>([]);
  const [config, setConfig] = useState<CrawlConfig>(DEFAULT_CONFIG);
  const [target, setTarget] = useState('');
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (projectId) api.project(projectId).then(p => { setProject(p); setTarget(p.rootUrl); }).catch(e => setToast(e.message));
    api.proxies().then(setProxies).catch(() => {});
  }, [projectId]);

  const set = <K extends keyof CrawlConfig>(k: K, v: CrawlConfig[K]) => setConfig(c => ({ ...c, [k]: v }));

  const parsePatterns = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean);

  const doImport = async () => {
    try {
      const cfg = await api.importRequest(importText);
      if (cfg.url) setTarget(cfg.url);
      setConfig(c => ({
        ...c,
        customHeaders: cfg.headers || c.customHeaders,
        cookies: [...(cfg.cookies || []), ...c.cookies],
      }));
      setShowImport(false);
      setToast('Request imported — sensitive values masked');
    } catch (e: any) { setToast(e.message); }
  };

  const start = async () => {
    if (!projectId) return;
    setStarting(true);
    try {
      // Root URL override: update project first if user changed the target
      if (target && target !== project?.rootUrl) await api.updateProject(projectId, { rootUrl: target });
      const r = await api.startCrawl(projectId, config);
      setToast('Crawl queued');
      nav(`/crawls/${r.crawl.id}`);
    } catch (e: any) { setToast(e.message); } finally { setStarting(false); }
  };

  const back = () => setStep(s => Math.max(0, s - 1));
  const next = () => setStep(s => Math.min(STEPS.length - 1, s + 1));

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="page-title">New Crawl</h1>
          <div className="small muted">{project?.name}</div>
        </div>
        <div className="grow" />
        <button className="btn" onClick={() => setShowImport(true)}>Import fetch/curl (§8)</button>
      </div>

      <div className="wizard-steps">
        {STEPS.map((s, i) => (
          <div key={s} className={`wizard-step ${i === step ? 'active' : i < step ? 'done' : ''}`}>{i + 1}. {s}</div>
        ))}
      </div>

      <Card>
        {step === 0 && (
          <>
            <div className="field-row">
              <Field label="Target URL"><input className="input mono" value={target} onChange={e => setTarget(e.target.value)} placeholder="https://example.com" /></Field>
              <Field label="Imported Request" hint="Paste fetch() or curl to prefill headers/cookies">
                <button className="btn" onClick={() => setShowImport(true)}>Import Request…</button>
              </Field>
            </div>
          </>
        )}

        {step === 1 && (
          <div className="field-row">
            <Field label="Maximum depth"><input className="input" type="number" value={config.maxDepth} onChange={e => set('maxDepth', +e.target.value)} /></Field>
            <Field label="Maximum pages"><input className="input" type="number" value={config.maxPages} onChange={e => set('maxPages', +e.target.value)} /></Field>
            <Field label="Follow external links (§37) — off by default">
              <div className="row"><Switch on={config.followExternalLinks} onChange={v => set('followExternalLinks', v)} /><span className="small muted">{config.followExternalLinks ? 'ON' : 'OFF'}</span></div>
            </Field>
            <Field label="Follow redirects (§39)"><div className="row"><Switch on={config.followRedirects} onChange={v => set('followRedirects', v)} /><span className="small muted">{config.followRedirects ? 'ON' : 'OFF'}</span></div></Field>
            <Field label="Maximum assets"><input className="input" type="number" value={config.maxAssets} onChange={e => set('maxAssets', +e.target.value)} /></Field>
            <Field label="Maximum bytes"><input className="input" type="number" value={config.maxBytes} onChange={e => set('maxBytes', +e.target.value)} /></Field>
          </div>
        )}

        {step === 2 && (
          <>
            <div className="card-title">Resources to capture (§2)</div>
            {RES_LABELS.map(([k, label]) => (
              <div className="checkbox-row" key={k}>
                <Switch on={config.resources[k]} onChange={v => set('resources', { ...config.resources, [k]: v })} />
                <span>{label}</span>
              </div>
            ))}
          </>
        )}

        {step === 3 && (
          <div className="field-row">
            <Field label="Enable JavaScript rendering (§10)">
              <div className="row"><Switch on={config.enableJavaScript} onChange={v => set('enableJavaScript', v)} /><span className="small muted">{config.enableJavaScript ? 'ON — Playwright Chromium' : 'OFF — pure HTTP'}</span></div>
            </Field>
            <Field label="Browser">
              <select className="select" value={config.browser} onChange={e => set('browser', e.target.value)}><option>Chromium</option></select>
            </Field>
            <Field label="Viewport width"><input className="input" type="number" value={config.viewport.width} onChange={e => set('viewport', { ...config.viewport, width: +e.target.value })} /></Field>
            <Field label="Viewport height"><input className="input" type="number" value={config.viewport.height} onChange={e => set('viewport', { ...config.viewport, height: +e.target.value })} /></Field>
          </div>
        )}

        {step === 4 && (
          <div className="field-row">
            <Field label="Proxy (§12)" hint={proxies.length === 0 ? 'No proxies configured' : undefined}>
              <select className="select" value={config.proxyId || ''} onChange={e => set('proxyId', e.target.value || null)}>
                <option value="">None</option>
                {proxies.map(p => <option key={p.id} value={p.id}>{p.name} ({p.host}:{p.port})</option>)}
              </select>
            </Field>
            <Field label="Per-host concurrency (§34)"><input className="input" type="number" value={config.perHostConcurrency} onChange={e => set('perHostConcurrency', +e.target.value)} /></Field>
            <Field label="Minimum request delay (ms) — responsible load distribution"><input className="input" type="number" value={config.minDelayMs} onChange={e => set('minDelayMs', +e.target.value)} /></Field>
            <Field label="Maximum request delay (ms)"><input className="input" type="number" value={config.maxDelayMs} onChange={e => set('maxDelayMs', +e.target.value)} /></Field>
          </div>
        )}

        {step === 5 && (
          <>
            <div className="field-row">
              <Field label="Include patterns (glob/regex, one per line)" hint="/products/*&#10;/docs/*">
                <textarea className="input mono" rows={4} defaultValue="" onChange={e => set('includePatterns', parsePatterns(e.target.value))} />
              </Field>
              <Field label="Exclude patterns (one per line)" hint="/logout">
                <textarea className="input mono" rows={4} onChange={e => set('excludePatterns', parsePatterns(e.target.value))} />
              </Field>
              <Field label="Custom headers (JSON)">
                <textarea className="input mono" rows={4} placeholder='{"X-Custom": "value"}' onChange={e => {
                  try { set('customHeaders', JSON.parse(e.target.value || '{}')); } catch { /* partial */ }
                }} />
              </Field>
              <Field label="Custom data attributes (§21)">
                <input className="input mono" placeholder="data-image-url, data-bg-src" onChange={e => set('customDataAttrs', e.target.value.split(',').map(s => s.trim()).filter(Boolean))} />
              </Field>
              <Field label="robots.txt policy (§38)">
                <select className="select" value={config.robotsMode} onChange={e => set('robotsMode', e.target.value as any)}>
                  <option value="RESPECT_ROBOTS">RESPECT_ROBOTS (default)</option>
                  <option value="IGNORE_ROBOTS">IGNORE_ROBOTS</option>
                  <option value="CUSTOM_POLICY">CUSTOM_POLICY</option>
                </select>
              </Field>
              <Field label="Timeout (ms)"><input className="input" type="number" value={config.timeoutMs} onChange={e => set('timeoutMs', +e.target.value)} /></Field>
              <Field label="Max retries (§41)"><input className="input" type="number" value={config.maxRetries} onChange={e => set('maxRetries', +e.target.value)} /></Field>
              <Field label="User agent (§36)"><input className="input mono" value={config.userAgent} onChange={e => set('userAgent', e.target.value)} /></Field>
            </div>
            <div className="checkbox-row">
              <Switch on={config.allowPrivateNetworks} onChange={v => set('allowPrivateNetworks', v)} />
              <span>Allow private network targets (SSRF exception — localhost/private ranges, §44/§76)</span>
            </div>
          </>
        )}

        {step === 6 && (
          <>
            <dl className="kv">
              <dt>Target</dt><dd className="mono">{target}</dd>
              <dt>Depth / pages</dt><dd>{config.maxDepth} / {config.maxPages}</dd>
              <dt>External links</dt><dd>{config.followExternalLinks ? 'ON' : 'OFF'}</dd>
              <dt>Resources</dt><dd>{RES_LABELS.filter(([k]) => config.resources[k]).map(([, l]) => l).join(', ') || 'none'}</dd>
              <dt>JavaScript</dt><dd>{config.enableJavaScript ? `${config.browser} @ ${config.viewport.width}×${config.viewport.height}` : 'OFF'}</dd>
              <dt>Proxy</dt><dd>{proxies.find(p => p.id === config.proxyId)?.name || 'None'}</dd>
              <dt>Delay</dt><dd>{config.minDelayMs}–{config.maxDelayMs} ms · {config.perHostConcurrency}/host</dd>
              <dt>robots.txt</dt><dd><Badge status={config.robotsMode === 'RESPECT_ROBOTS' ? 'UP' : 'PAUSED'} /> {config.robotsMode}</dd>
              <dt>Retries / timeout</dt><dd>{config.maxRetries} × exponential · {config.timeoutMs} ms</dd>
            </dl>
          </>
        )}

        <div className="row mt" style={{ justifyContent: 'space-between' }}>
          <button className="btn" onClick={back} disabled={step === 0}>← Back</button>
          {step < STEPS.length - 1 ? (
            <button className="btn btn-primary" onClick={next} disabled={step === 0 && !target}>Next →</button>
          ) : (
            <button className="btn btn-primary" onClick={start} disabled={starting}>{starting ? 'Starting…' : '▶ Start Crawl'}</button>
          )}
        </div>
      </Card>

      <Modal open={showImport} title="Import fetch / curl request (§8)" onClose={() => setShowImport(false)}>
        <Field label="Paste a fetch(...) or curl command" hint="Authorization headers and cookies are stored encrypted and masked in the UI.">
          <textarea className="input mono" rows={8} value={importText} onChange={e => setImportText(e.target.value)}
            placeholder={"curl 'https://example.com/api/data' \\\n  -H 'Authorization: Bearer ...' \\\n  -H 'Cookie: session=...'"} />
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowImport(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={doImport} disabled={!importText.trim()}>Import</button>
        </div>
      </Modal>
    </>
  );
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DeviceCode, FolderCheck, InstallPlan, InstallProgress, KeyCheck, LicenseResult, PluginChoice, VoicePlan } from "../shared/types";
import {
  ALWAYS,
  FOOTAGE_KEYS,
  INSTALL_STEPS,
  PART_GROUPS,
  URLS,
  VOICE_ENGINES,
  WRITING_KEY,
  WRITING_OTHER,
  formatKey,
  gb,
  keyComplete,
  partsForVoice,
  type KeyRow,
} from "./data";
import { KeyLogo, PartLogo, VoiceLogo } from "./logos";
import {
  GlyphDone,
  GlyphFailed,
  GlyphPending,
  GlyphRunning,
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconChevron,
  IconChip,
  IconCopy,
  IconDrive,
  IconExternal,
  IconFolder,
  IconGithub,
  IconKey,
  IconPlay,
  IconRetry,
} from "./icons";
import { Button, Checkbox, Details, Progress, SecretInput, Spinner, Switch, WaitLine, markUrl } from "./ui";
import type { Draft, StepProps } from "./wizard-types";

const api = window.vidlift;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* ------------------------------------------------------------ layout */

function Page({
  title,
  sub,
  head,
  children,
  left,
  right,
}: {
  title: ReactNode;
  sub?: ReactNode;
  head?: ReactNode;
  children?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <>
      <div className="content">
        <div className="content-inner fade">
          {head}
          <h1 className="title">{title}</h1>
          {sub && <p className="sub">{sub}</p>}
          {children}
        </div>
      </div>
      <div className="footer-wrap">
        <div className="footer">
          <div className="footer-left">{left}</div>
          <div className="footer-right">{right}</div>
        </div>
      </div>
    </>
  );
}

const BackButton = ({ onClick }: { onClick: () => void }) => (
  <Button icon={<IconArrowLeft />} onClick={onClick}>
    Back
  </Button>
);

function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const t = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return [
    copied,
    (text: string) => {
      void api.copy(text);
      setCopied(true);
      window.clearTimeout(t.current);
      t.current = window.setTimeout(() => setCopied(false), 1500);
    },
  ];
}

/* ------------------------------------------------------------ 1. welcome */

export function WelcomeStep({ go }: StepProps) {
  return (
    <Page
      head={<img src={markUrl} alt="" width={56} height={56} style={{ display: "block", marginBottom: 24 }} />}
      title="Welcome to VidLift"
      sub="Setup takes 15 to 30 minutes and needs the internet."
      right={
        <Button variant="primary" onClick={() => go("github")}>
          Start
        </Button>
      }
    >
      <div className="card facts section">
        <div className="fact">
          <IconKey />
          <span>
            <b>Your licence key</b> <span className="dim">— in your welcome email</span>
          </span>
        </div>
        <div className="fact">
          <IconGithub />
          <span>
            <b>A GitHub account</b> <span className="dim">with the VidLift invite accepted</span>
          </span>
        </div>
        <div className="fact">
          <IconDrive />
          <span>
            <b>About 15 GB</b> <span className="dim">free space</span>
          </span>
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 2. licence */

export function LicenseStep({ draft, update, go, back }: StepProps) {
  const key = draft.licenseKey;
  const ok = keyComplete(key);
  const [checking, setChecking] = useState(false);
  const res = draft.license && draft.license.key === key ? draft.license : null;
  const next = async () => {
    if (!ok || checking) return;
    if (res?.ok && res.status !== "ended") return go("location");
    setChecking(true);
    let r: LicenseResult;
    try {
      r = await api.activateLicense(key);
    } catch (e) {
      r = { ok: false, error: "unreachable", message: errText(e) };
    }
    setChecking(false);
    update({ license: { ...r, key: r.key ?? key } });
    if (r.ok && r.status !== "ended") go("location", { licenseKey: key, license: { ...r, key } });
  };
  return (
    <Page
      title="Enter your licence key"
      left={<BackButton onClick={back} />}
      right={
        <Button variant="primary" disabled={!ok || checking} onClick={() => void next()}>
          Continue
        </Button>
      }
    >
      <div className="section stack">
        <input
          className="input key-input"
          value={key}
          placeholder="VL-XXXX-XXXX-XXXX-XXXX"
          aria-label="Licence key"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            const v = formatKey(e.target.value);
            update({ licenseKey: v, license: v === key ? draft.license : null });
          }}
          onKeyDown={(e) => e.key === "Enter" && void next()}
        />
        <div>
          <button type="button" className="btn-link" onClick={() => void api.openExternal(URLS.skool)}>
            Where's my key?
          </button>
        </div>
        {checking && <WaitLine>Checking your licence</WaitLine>}
        {res && !checking && <LicenseCard res={res} onRetry={() => void next()} onOtherAccount={() => go("github")} />}
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 3. github */

type GhPhase =
  | { k: "idle" }
  | { k: "starting" }
  | { k: "startError"; message: string }
  | { k: "code"; code: DeviceCode }
  | { k: "codeEnded"; message: string }
  | { k: "checking"; login: string }
  | { k: "result"; login: string; res: LicenseResult };

export function GithubStep({ draft, update, go, back }: StepProps) {
  const [phase, setPhase] = useState<GhPhase>(() =>
    draft.license && draft.githubLogin
      ? { k: "result", login: draft.githubLogin, res: draft.license }
      : draft.githubLogin
        ? { k: "checking", login: draft.githubLogin }
        : { k: "idle" },
  );
  const [copied, copy] = useCopied();
  const opened = useRef<string | null>(null);

  const start = async () => {
    setPhase({ k: "starting" });
    update({ license: null });
    try {
      const code = await api.githubStart();
      setPhase({ k: "code", code });
      if (opened.current !== code.device_code) {
        opened.current = code.device_code;
        void api.openExternal(code.verification_uri);
      }
    } catch (e) {
      setPhase({ k: "startError", message: errText(e) });
    }
  };

  // Poll GitHub every `interval` seconds while the code is on screen.
  useEffect(() => {
    if (phase.k !== "code") return;
    const code = phase.code;
    let interval = Math.max(1, code.interval);
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const r = await api.githubPoll(code.device_code);
        if (cancelled) return;
        if (r.status === "pending" || r.status === "slow_down") {
          if (r.status === "slow_down") interval += 5;
          timer = window.setTimeout(tick, interval * 1000);
        } else if (r.status === "ok") {
          update({ githubLogin: r.login });
          void api.saveState({ githubLogin: r.login });
          setPhase({ k: "checking", login: r.login });
        } else {
          setPhase({ k: "codeEnded", message: "message" in r && r.message ? r.message : "The code was not approved." });
        }
      } catch (e) {
        if (!cancelled) setPhase({ k: "codeEnded", message: errText(e) });
      }
    };
    timer = window.setTimeout(tick, interval * 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [phase, update]);

  // Signed in: check the licence against this GitHub account.
  useEffect(() => {
    if (phase.k !== "checking") return;
    let cancelled = false;
    void (async () => {
      let res: LicenseResult;
      try {
        res = await api.activateLicense(draft.licenseKey);
      } catch (e) {
        res = { ok: false, error: "unreachable", message: errText(e) };
      }
      if (cancelled) return;
      update(res.key ? { license: res, licenseKey: res.key } : { license: res });
      setPhase({ k: "result", login: phase.login, res });
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, draft.licenseKey, update]);

  const active = phase.k === "result" && phase.res.ok && phase.res.status !== "ended";
  // No licence on this account, or the key typed was refused: the key by hand.
  const byHand = phase.k === "result" && !phase.res.ok && ["key_not_found", "key_unknown", "bad_request"].includes(phase.res.error ?? "");
  const login = phase.k === "checking" || phase.k === "result" ? phase.login : null;

  const recheck = () => {
    if (!login) return void start();
    update({ license: null });
    setPhase({ k: "checking", login });
  };

  let primary: ReactNode;
  if (phase.k === "idle" || phase.k === "starting" || phase.k === "startError") {
    primary = (
      <Button variant="primary" icon={<IconGithub />} disabled={phase.k === "starting"} onClick={() => void start()}>
        Sign in with GitHub
      </Button>
    );
  } else {
    primary = byHand ? (
      <Button variant="primary" onClick={() => go("license", { license: null })}>
        Enter my key
      </Button>
    ) : (
      <Button variant="primary" disabled={!active} onClick={() => go("location")}>
        Continue
      </Button>
    );
  }

  return (
    <Page title="Sign in with GitHub" left={<BackButton onClick={back} />} right={primary}>
      <div className="section stack">
        {phase.k === "starting" && <WaitLine>Asking GitHub for a code</WaitLine>}

        {phase.k === "startError" && (
          <div className="card danger">
            <div className="card-title danger-text">
              <IconAlert />
              Couldn't reach GitHub
            </div>
            <div className="msg selectable">{phase.message}</div>
          </div>
        )}

        {phase.k === "code" && (
          <div className="card stack" style={{ gap: 16 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="code">{phase.code.user_code}</span>
              <Button icon={copied ? <IconCheck /> : <IconCopy />} onClick={() => copy(phase.code.user_code)}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div>
              <Button icon={<IconExternal />} onClick={() => void api.openExternal(phase.code.verification_uri)}>
                Open {phase.code.verification_uri.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </Button>
            </div>
            <WaitLine>Waiting for you to approve on GitHub</WaitLine>
          </div>
        )}

        {phase.k === "codeEnded" && (
          <div className="card warn">
            <div className="card-title lead tone-warn">
              <IconAlert />
              {phase.message}
            </div>
            <div className="actions">
              <Button icon={<IconRetry />} onClick={() => void start()}>
                Get a new code
              </Button>
            </div>
          </div>
        )}

        {login && (
          <div className="row dim">
            <IconGithub />
            <span>
              Signed in as <b style={{ color: "var(--text)" }}>@{login}</b>
            </span>
          </div>
        )}

        {phase.k === "checking" && <WaitLine>Checking your licence</WaitLine>}

        {phase.k === "result" && !byHand && <LicenseCard res={phase.res} onRetry={recheck} onOtherAccount={() => void start()} />}
        {byHand && (
          <div className="card warn">
            <div className="card-title lead tone-warn">
              <IconAlert />
              <span className="selectable">{phase.k === "result" && phase.res.message ? phase.res.message : "No licence found for this GitHub account."}</span>
            </div>
          </div>
        )}
      </div>
    </Page>
  );
}

function LicenseCard({ res, onRetry, onOtherAccount }: { res: LicenseResult; onRetry: () => void; onOtherAccount: () => void }) {
  if (res.ok && res.status !== "ended") {
    return (
      <div className="card success">
        <div className="card-title">
          <span className="success-text" style={{ display: "flex" }}>
            <IconCheck />
          </span>
          Licence active{res.name ? ` · ${res.name}` : ""}
        </div>
        {res.skool && <div className="msg">Skool: {res.skool}</div>}
      </div>
    );
  }
  if (res.ok && res.status === "ended") {
    return (
      <div className="card warn">
        <div className="card-title lead tone-warn">
          <IconAlert />
          Your Skool membership has ended. Renew to install VidLift.
        </div>
        <div className="actions">
          <Button icon={<IconExternal />} onClick={() => void api.openExternal(URLS.skool)}>
            Renew on Skool
          </Button>
          <Button icon={<IconRetry />} onClick={onRetry}>
            I've renewed
          </Button>
        </div>
      </div>
    );
  }
  const code = res.error ?? "";
  const resign = code === "no_token" || code === "github_invalid";
  return (
    <div className="card danger">
      <div className="card-title lead tone-danger">
        <IconAlert />
        <span className="selectable">{res.message || "Your licence couldn't be checked."}</span>
      </div>
      <div className="actions">
        {code === "no_release_access" && (
          <Button icon={<IconExternal />} onClick={() => void api.openExternal(URLS.invite)}>
            Open the invite
          </Button>
        )}
        {(code === "github_mismatch" || code === "github_taken") && (
          <Button icon={<IconGithub />} onClick={onOtherAccount}>
            Use another GitHub account
          </Button>
        )}
        <Button icon={<IconRetry />} onClick={resign ? onOtherAccount : onRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 4. location */

export function LocationStep({ info, draft, update, go, back }: StepProps) {
  const dir = draft.installDir;
  // The default stays chosen unless the member picks another (2026-10-30, the
  // owner: "keep the default location selected in case user does not want to").
  const isDefault = dir === info.defaultInstallDir;
  const [check, setCheck] = useState<FolderCheck | null>(null);
  const [checkErr, setCheckErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setCheck(null);
    setCheckErr(null);
    api.checkFolder(dir).then(
      (c) => !cancelled && setCheck(c),
      (e) => !cancelled && setCheckErr(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [dir]);

  // A folder of its own inside whatever is picked (2026-10-30): picking
  // D:\CODING put app, runtime and user straight into the owner's coding
  // folder, beside their projects.
  const change = async () => {
    const p = await api.chooseFolder("Where to install VidLift", dir);
    if (!p) return;
    const sep = info.platform === "win32" ? "\\" : "/";
    const base = p.replace(/[\\/]+$/, "");
    const name = base.split(/[\\/]/).pop() ?? "";
    update({ installDir: name.toLowerCase() === "vidlift" ? base : `${base}${sep}VidLift` });
  };

  const blocked = !check || !check.ok;

  return (
    <Page
      title="Where to install"
      left={<BackButton onClick={back} />}
      right={
        <Button variant="primary" disabled={blocked} onClick={() => go("ai")}>
          Continue
        </Button>
      }
    >
      <div className="section stack">
        <div className="row">
          <div className="path-box selectable" title={dir}>
            <span>{dir}</span>
            {isDefault && <span className="tag path-tag">Default</span>}
          </div>
          <Button icon={<IconFolder />} onClick={() => void change()}>
            Change…
          </Button>
          {!isDefault && (
            <Button onClick={() => update({ installDir: info.defaultInstallDir })}>Use default</Button>
          )}
        </div>

        {!check && !checkErr && <WaitLine>Checking this folder</WaitLine>}
        {check && (
          <div className="dim">
            Free on this drive: <span className="mono" style={{ color: "var(--text)" }}>{check.freeGb == null ? "unknown" : gb(check.freeGb)}</span>
          </div>
        )}
        {check && check.message && (
          <div className={`row small ${check.ok ? "warn-text" : "danger-text"}`}>
            <IconAlert />
            <span>{check.message}</span>
          </div>
        )}
        {checkErr && (
          <div className="row small danger-text">
            <IconAlert />
            <span>{checkErr}</span>
          </div>
        )}
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 5. set up AI */

/** Each key's last answer, by variable, for the value it was asked about:
 * coming back to this step shows it again without asking twice. */
const checked = new Map<string, { value: string; result: KeyCheck }>();

type KeyStatus = KeyCheck | "checking" | null;

function KeyChip({ status }: { status: KeyStatus }) {
  if (!status) return null;
  if (status === "checking") {
    return (
      <span className="kchip" role="status">
        <Spinner />
        Checking…
      </span>
    );
  }
  if (status.state === "ok") {
    return (
      <span className="kchip ok" role="status" title={status.message}>
        <IconCheck />
        Works
      </span>
    );
  }
  if (status.state === "bad") {
    return (
      <span className="kchip bad" role="status" title={status.message}>
        <IconAlert />
        Not accepted
      </span>
    );
  }
  return (
    <span className="kchip saved" role="status" title={status.message}>
      Saved
    </span>
  );
}

/** One key: its name and signup link, the field, and whether it works. The
 * check runs 600 ms after the field is left or a key is pasted in. */
function KeyField({
  row,
  value,
  onChange,
  linkText = "Get a key",
  fact,
}: {
  row: KeyRow;
  value: string;
  onChange: (v: string) => void;
  linkText?: string;
  fact?: string;
}) {
  const [status, setStatus] = useState<KeyStatus>(() => {
    const c = checked.get(row.env);
    return value && c && c.value === value ? c.result : null;
  });
  const timer = useRef<number>(undefined);
  const pasted = useRef(false);
  const current = useRef(value);
  current.current = value;
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const schedule = (v: string) => {
    window.clearTimeout(timer.current);
    if (!v) return setStatus(null);
    const c = checked.get(row.env);
    if (c && c.value === v) return setStatus(c.result);
    timer.current = window.setTimeout(async () => {
      setStatus("checking");
      let result: KeyCheck;
      try {
        result = await api.testKey(row.env, v);
      } catch {
        result = { state: "unchecked", message: "Couldn't check right now" };
      }
      checked.set(row.env, { value: v, result });
      if (current.current === v) setStatus(result);
    }, 600);
  };

  const id = `key-${row.env}`;
  return (
    <div className="krow">
      <div className="krow-label">
        <span className="krow-name">
          <KeyLogo env={row.env} />
          <label htmlFor={id} title={row.env}>
            {row.label}
          </label>
        </span>
        <button type="button" className="klink" onClick={() => void api.openExternal(row.url)}>
          {linkText}
          <IconExternal />
        </button>
      </div>
      <SecretInput
        id={id}
        value={value}
        onChange={(v) => {
          onChange(v);
          if (pasted.current) {
            pasted.current = false;
            schedule(v);
          } else if (v !== value) {
            window.clearTimeout(timer.current);
            setStatus(null);
          }
        }}
        onPaste={() => {
          pasted.current = true;
        }}
        onBlur={() => schedule(current.current)}
      />
      <div className="krow-chip">
        <KeyChip status={status} />
      </div>
      {fact && <div className="krow-fact">{fact}</div>}
    </div>
  );
}

export function AiStep({ draft, update, go, back }: StepProps) {
  const keys = draft.keys;
  const voice = draft.voice;
  const [others, setOthers] = useState(() => WRITING_OTHER.some((k) => keys[k.env]));
  const engine = VOICE_ENGINES.find((e) => e.id === voice.engine) ?? VOICE_ENGINES[0];

  const setKey = (env: string, v: string) => {
    const next = { ...keys };
    if (v) next[env] = v;
    else delete next[env];
    update({ keys: next });
  };
  const field = (row: KeyRow, extra: { linkText?: string; fact?: string } = {}) => (
    <KeyField key={row.env} row={row} value={keys[row.env] ?? ""} onChange={(v) => setKey(row.env, v)} {...extra} />
  );
  const setVoice = (v: VoicePlan) => update({ voice: v });
  // The voice picks the Parts page's ticks: Kokoro for the local voice.
  const next = (v: VoicePlan, patch: Partial<Draft> = {}) => go("parts", { ...patch, voice: v, parts: partsForVoice(draft.parts, v.mode) });

  const option = (mode: "local" | "online", name: string, desc: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={voice.mode === mode}
      className={`vopt${voice.mode === mode ? " on" : ""}`}
      onClick={() => setVoice(mode === "local" ? { mode, engine: voice.engine } : { mode, engine: engine.id })}
    >
      <span className="radio" />
      <span className="vopt-text">
        <span className="vopt-name">{name}</span>
        <span className="vopt-desc">{desc}</span>
      </span>
    </button>
  );

  return (
    <Page
      title="Set up AI"
      sub={<span className="muted">Keys stay on this computer. Add or change them any time in Settings › Plugins.</span>}
      left={<BackButton onClick={back} />}
      right={
        <>
          <Button onClick={() => next({ mode: "local" }, { keys: {} })}>Do this later</Button>
          <Button variant="primary" onClick={() => next(voice.mode === "online" ? { mode: "online", engine: engine.id } : { mode: "local" })}>
            Continue
          </Button>
        </>
      }
    >
      <div className="section stack">
        <section className="card acard" aria-labelledby="ai-writing">
          <div className="acard-head">
            <h2 id="ai-writing">Writing and planning</h2>
            <span className="tag">Recommended</span>
          </div>
          {field(WRITING_KEY, { linkText: "Get a free key" })}
          <button type="button" className={`toggle-link${others ? " open" : ""}`} aria-expanded={others} onClick={() => setOthers(!others)}>
            <IconChevron />
            Use another provider
          </button>
          {others && <div className="acard-more">{WRITING_OTHER.map((k) => field(k))}</div>}
        </section>

        <section className="card acard" aria-labelledby="ai-voice">
          <div className="acard-head">
            <h2 id="ai-voice">Voice</h2>
            <span className="tag">Recommended</span>
          </div>
          <div className="vopts" role="radiogroup" aria-label="Voice">
            {option("local", "Local voice", "Free, runs on this computer · Kokoro · about 400 MB")}
            {option("online", "Online voice", "Your own account with a voice provider")}
          </div>
          {voice.mode === "online" && (
            <>
              <div className="seg" role="radiogroup" aria-label="Voice provider">
                {VOICE_ENGINES.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    role="radio"
                    aria-checked={e.id === engine.id}
                    className={`seg-opt${e.id === engine.id ? " on" : ""}`}
                    onClick={() => setVoice({ mode: "online", engine: e.id })}
                  >
                    <VoiceLogo id={e.id} size={14} />
                    {e.label}
                  </button>
                ))}
              </div>
              {field(engine.key)}
            </>
          )}
        </section>

        <section className="card acard" aria-labelledby="ai-footage">
          <div className="acard-head">
            <h2 id="ai-footage">Footage</h2>
          </div>
          {FOOTAGE_KEYS.map((k) => field(k, { fact: k.fact }))}
        </section>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 6. parts */

export function PartsStep({ draft, update, go, back }: StepProps) {
  const parts = new Set(draft.parts);
  const packs = new Set(draft.packs);
  // Plugins the signed catalog offers on their own (V3-F5), the recommended ones ticked.
  const [more, setMore] = useState<PluginChoice[]>([]);
  useEffect(() => {
    let live = true;
    void window.vidlift.plugins().then((list) => {
      if (!live) return;
      setMore(list);
      if (draft.plugins === null) update({ plugins: list.filter((p) => p.recommended).map((p) => p.id) });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const chosen = new Set(draft.plugins ?? []);
  const setPlugin = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    update({ plugins: [...next] });
  };

  const setPart = (id: string, on: boolean) => {
    const next = new Set(parts);
    if (on) {
      next.add(id);
      if (id === "tts") next.add("ai");
    } else {
      next.delete(id);
      if (id === "ai") next.delete("tts");
    }
    update({ parts: [...next] });
  };
  const setPack = (id: string, on: boolean) => {
    const next = new Set(packs);
    if (on) next.add(id);
    else next.delete(id);
    update({ packs: [...next] });
  };

  let total = ALWAYS.reduce((s, r) => s + r.gb, 0);
  for (const g of PART_GROUPS) for (const r of g.rows) if ((g.kind === "parts" ? parts : packs).has(r.id)) total += r.gb;

  return (
    <Page
      title="Choose your plugins"
      sub="Anything left out can be added later in Settings › Plugins."
      left={
        <>
          <BackButton onClick={back} />
          <span className="footer-note">
            About <span className="mono">{total.toFixed(1)} GB</span> to download
          </span>
        </>
      }
      right={
        <Button variant="primary" onClick={() => go("install")}>
          Continue
        </Button>
      }
    >
      <div className="section">
        <div className="group">
        <div className="group-head">Always installed</div>
        {ALWAYS.map((r) => (
          <div className="part locked" key={r.id}>
            <Checkbox on locked label={r.name} />
            <span className="part-mark">
              <PartLogo id={r.id} />
            </span>
            <div className="part-text">
              <span className="part-name">{r.name}</span>
            </div>
            <span className="part-size">{r.size}</span>
          </div>
        ))}
        </div>
        {more.length > 0 && (
          <div className="group">
            <div className="group-head">More plugins</div>
            {more.map((r) => {
              const on = chosen.has(r.id);
              return (
                <div className="part" key={r.id} onClick={() => setPlugin(r.id, !on)}>
                  <Checkbox on={on} label={r.name} onChange={(v) => setPlugin(r.id, v)} />
                  <span className="part-mark" />
                  <div className="part-text">
                    <span className="part-name">{r.name}</span>
                    {r.line && <span className="part-desc">{r.line}</span>}
                  </div>
                  <span className="part-size">{r.size ? `about ${Math.max(1, Math.round(r.size / 1e6))} MB` : ""}</span>
                </div>
              );
            })}
          </div>
        )}
        {PART_GROUPS.map((g) => (
          <div className="group" key={g.title}>
            <div className="group-head">{g.title}</div>
            {g.rows.map((r) => {
              const on = (g.kind === "parts" ? parts : packs).has(r.id);
              const set = g.kind === "parts" ? setPart : setPack;
              return (
                <div className="part" key={r.id} onClick={() => set(r.id, !on)}>
                  <Checkbox on={on} label={r.name} onChange={(v) => set(r.id, v)} />
                  <span className="part-mark">
                    <PartLogo id={r.id} />
                  </span>
                  <div className="part-text">
                    <span className="part-name">{r.name}</span>
                    {r.desc && <span className="part-desc">{r.desc}</span>}
                  </div>
                  <span className="part-size">{r.size}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 7. install */

export function InstallStep({ draft, go }: StepProps) {
  const [p, setP] = useState<InstallProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, copy] = useCopied();
  const last = useRef<InstallProgress | null>(null);
  const started = useRef(false);
  const [finished, setFinished] = useState(false);

  const plan: InstallPlan = {
    parts: draft.parts,
    packs: draft.packs,
    keys: draft.keys,
    voice: draft.voice,
    plugins: draft.plugins ?? [],
  };

  const run = async () => {
    setError(null);
    try {
      await api.install(plan);
      const err = last.current?.error;
      if (err) setError(err);
      // Parts or packs left for later: the page stays, listing them, until
      // the member reads it and goes on.
      else if (last.current?.notes?.length) setFinished(true);
      else go("done");
    } catch (e) {
      setError(last.current?.error || errText(e));
    }
  };

  useEffect(() => {
    const off = api.onProgress((x) => {
      last.current = x;
      setP(x);
      if (x.error) setError(x.error);
    });
    if (!started.current) {
      started.current = true;
      void run();
    }
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = INSTALL_STEPS;
  const done = new Set(p?.done ?? []);
  const current = p?.step ?? "prepare";
  const log = p?.log ?? [];

  return (
    <Page title="Installing VidLift">
      <div className="section stack" style={{ gap: 18 }}>
        <ol className="isteps">
          {rows.map((s) => {
            const state = done.has(s.id) ? "done" : s.id === current ? (error ? "failed" : "running") : "pending";
            return (
              <li key={s.id} className={`istep ${state}`}>
                <span className="istep-glyph">
                  {state === "done" ? <GlyphDone /> : state === "running" ? <GlyphRunning /> : state === "failed" ? <GlyphFailed /> : <GlyphPending />}
                </span>
                <div className="istep-body">
                  <div className="istep-label">{s.label}</div>
                  {state === "running" && (
                    <>
                      <div className="istep-msg">{p?.message || "Starting"}</div>
                      <Progress fraction={p ? p.fraction : null} />
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {p?.hardware && (
          <div className="card row" style={{ padding: "12px 16px" }}>
            <span className="dim" style={{ display: "flex" }}>
              <IconChip />
            </span>
            <span>
              <span className="dim">This computer · </span>
              {p.hardware}
            </span>
          </div>
        )}

        {!!p?.notes?.length && (
          <div className="card install-notes">
            {p.notes.map((n) => (
              <div key={n} className="row small warn-text">
                <IconAlert />
                <span className="selectable">{n}</span>
              </div>
            ))}
            {finished && (
              <div className="actions">
                <Button variant="primary" onClick={() => go("done")}>
                  Continue
                </Button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="card danger">
            <div className="card-title lead tone-danger">
              <IconAlert />
              <span className="selectable">{error}</span>
            </div>
            <div className="actions">
              <Button variant="primary" icon={<IconRetry />} onClick={() => void run()}>
                Try again
              </Button>
              <Button icon={copied ? <IconCheck /> : <IconCopy />} onClick={() => copy([error, "", ...log].join("\n"))}>
                {copied ? "Copied" : "Copy details"}
              </Button>
            </div>
          </div>
        )}

        <Details lines={log} />
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ 8. done */

export function DoneStep({ draft, update }: StepProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.finish({ crashReports: draft.crashReports, openAtLogin: draft.openAtLogin });
    } catch (e) {
      setErr(errText(e));
      setBusy(false);
    }
  };
  return (
    <Page
      head={
        <div style={{ marginBottom: 20 }}>
          <GlyphDone size={48} />
        </div>
      }
      title="VidLift is ready"
      right={
        <Button variant="primary" icon={<IconPlay />} disabled={busy} onClick={() => void open()}>
          Open VidLift
        </Button>
      }
    >
      <div className="section">
        <div className="switch-row">
          <Switch on={draft.crashReports} label="Send crash reports to the VidLift team" onChange={(v) => update({ crashReports: v })} />
          <div>
            <div style={{ fontWeight: 500 }}>Send crash reports to the VidLift team</div>
            <div className="small muted" style={{ marginTop: 2 }}>
              Errors and system details only. Never your videos or keys.
            </div>
          </div>
        </div>
        <div className="switch-row">
          <Switch on={draft.openAtLogin} label="Open VidLift when I sign in" onChange={(v) => update({ openAtLogin: v })} />
          <div style={{ fontWeight: 500 }}>Open VidLift when I sign in</div>
        </div>
        {err && (
          <div className="row small danger-text" style={{ marginTop: 12 }}>
            <IconAlert />
            <span className="selectable">{err}</span>
          </div>
        )}
      </div>
    </Page>
  );
}

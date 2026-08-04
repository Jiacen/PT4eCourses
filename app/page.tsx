"use client";

import {
  ArrowRight,
  BookOpenCheck,
  CircleUserRound,
  LockKeyhole,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Smartphone
} from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import PdfViewer from "@/components/PdfViewer";

type StudentState = {
  authenticated: boolean;
  phone: string;
  event: { id: string; title: string; city?: string; startsAt: string; endsAt: string };
  course?: { title: string };
  materials: Array<{ id: string; title: string; sortOrder: number }>;
};

type EventChoice = { id: string; title: string; city?: string; startsAt: string; endsAt: string };

export default function StudentHome() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [choices, setChoices] = useState<EventChoice[]>([]);
  const [state, setState] = useState<StudentState | null>(null);
  const [activeMaterial, setActiveMaterial] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const sidebarResizeRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadMe() {
    const response = await fetch("/api/student/me", { cache: "no-store" });
    if (!response.ok) {
      setLoading(false);
      return;
    }
    const data = await response.json();
    setState(data);
    setActiveMaterial(data.materials[0]?.id || "");
    setLoading(false);
  }

  useEffect(() => {
    loadMe();
  }, []);

  async function login(event: FormEvent, eventId?: string) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/student/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, password, eventId })
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "登录失败");
      return;
    }
    if (data.requiresEventSelection) {
      setChoices(data.events);
      return;
    }
    await loadMe();
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    setState(null);
    setChoices([]);
    setActiveMaterial("");
  }

  if (loading) {
    return (
      <main
        className="student-app student-loading"
        onContextMenu={(event) => event.preventDefault()}
        onDragStart={(event) => event.preventDefault()}
      >
        <span className="student-eyebrow">SITRAIN / DIGITAL TEXTBOOK</span>
        <strong>正在载入电子教材平台...</strong>
      </main>
    );
  }

  if (!state) {
    return (
      <main
        className="student-app student-login"
        onContextMenu={(event) => event.preventDefault()}
        onDragStart={(event) => event.preventDefault()}
      >
        <header className="student-login-header">
          <div className="student-wordmark">SITRAIN <span>电子教材平台</span></div>
          <span className="student-header-meta">TRAINING TEXTBOOK / ONLINE</span>
        </header>

        <section className="student-login-intro">
          <div className="student-hero-copy">
            <span className="student-eyebrow">LEARN WITH PURPOSE / 01</span>
            <h1><span>SITRAIN</span>电子教材平台</h1>
            <p>输入报名手机号与课程密码，开始学习</p>
          </div>

          <div className="student-steps" aria-label="登录及学习流程">
            <article className="student-step">
              <span className="student-step-number">01</span>
              <CircleUserRound aria-hidden="true" />
              <h2>验证身份</h2>
              <p>输入报名手机号与课程密码，验证学习资格。</p>
            </article>
            <ArrowRight className="student-step-arrow" aria-hidden="true" />
            <article className="student-step">
              <span className="student-step-number">02</span>
              <Search aria-hidden="true" />
              <h2>选择课程</h2>
              <p>如有多个有效课程，从清单中选择本次学习内容。</p>
            </article>
            <ArrowRight className="student-step-arrow" aria-hidden="true" />
            <article className="student-step">
              <span className="student-step-number">03</span>
              <BookOpenCheck aria-hidden="true" />
              <h2>开始学习</h2>
              <p>进入教材阅读页面，按章节开启高效学习。</p>
            </article>
          </div>

          <div className="student-hero-image" role="img" aria-label="打开的工业技术培训教材" />
        </section>

        <section className="student-login-panel">
          <form className="student-login-form" onSubmit={login}>
            <div className="student-form-heading">
              <span className="student-eyebrow">STUDENT ACCESS / 02</span>
              <h2>学员登录</h2>
              <p>请输入报名手机号与课程密码以访问电子教材平台。</p>
            </div>

            <label className="student-field">
              <span>报名手机号</span>
              <span className="student-input-wrap">
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="请输入报名手机号"
                  required
                />
                <Smartphone size={20} aria-hidden="true" />
              </span>
            </label>

            <label className="student-field">
              <span>课程密码</span>
              <span className="student-input-wrap">
                <input
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  type="password"
                  autoComplete="current-password"
                  placeholder="请输入课程密码"
                  required
                />
                <LockKeyhole size={20} aria-hidden="true" />
              </span>
            </label>

            {error ? <p className="student-error" role="alert">{error}</p> : null}
            <button className="student-login-button" type="submit">
              进入教材 <ArrowRight size={19} aria-hidden="true" />
            </button>

            {choices.length ? (
              <div className="student-choice-list">
                <p>该手机号当前有多个有效课程，请选择：</p>
                {choices.map((choice) => (
                  <button className="student-choice-button" type="button" key={choice.id} onClick={(event) => login(event, choice.id)}>
                    <span>{choice.title}</span>
                    <span>{choice.city || "在线课程"}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <p className="student-form-note">如无法登录，请联系本次课程的培训管理员。</p>
          </form>
        </section>

        <footer className="student-login-footer">
          <span>© {new Date().getFullYear()} SITRAIN 电子教材平台</span>
          <span>LEARNING MATERIALS / AUTHORIZED ACCESS ONLY</span>
        </footer>
      </main>
    );
  }

  const active = state.materials.find((item) => item.id === activeMaterial);
  const watermark = `SIEMENS ${state.phone} ${state.event.title} ${new Date().toLocaleString()}`;

  function clampSidebarWidth(width: number) {
    const viewportLimit = typeof window === "undefined" ? 560 : Math.max(320, window.innerWidth * 0.46);
    return Math.min(560, viewportLimit, Math.max(220, width));
  }

  return (
    <main
      className="student-app shell student-shell"
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
    >
      <header className="topbar student-topbar">
        <div className="student-reader-brand">
          <div className="student-wordmark">SITRAIN <span>电子教材平台</span></div>
          <div>
            <div className="brand">{state.course?.title || state.event.title}</div>
            <div className="muted">{state.event.title}</div>
          </div>
        </div>
        <button className="secondary student-logout" onClick={logout} title="退出登录">
          <LogOut size={16} /> 退出
        </button>
      </header>
      <section
        className={`viewer-layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
        style={{
          gridTemplateColumns: sidebarCollapsed
            ? "52px 0 minmax(0, 1fr)"
            : `${sidebarWidth}px 8px minmax(0, 1fr)`
        }}
      >
        <aside className="sidebar">
          <button
            className="secondary icon-button sidebar-toggle"
            onClick={() => setSidebarCollapsed((value) => !value)}
            title={sidebarCollapsed ? "展开章节导览" : "收起章节导览"}
            aria-label={sidebarCollapsed ? "展开章节导览" : "收起章节导览"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <span className="student-eyebrow">COURSE CONTENT</span>
          <h3>课程章节</h3>
          <div className="material-list">
            {state.materials.map((material) => (
              <button
                className={`material-button ${material.id === activeMaterial ? "active" : ""}`}
                key={material.id}
                onClick={() => setActiveMaterial(material.id)}
              >
                {material.title}
              </button>
            ))}
          </div>
        </aside>
        <div
          className="sidebar-resizer"
          role="separator"
          aria-label="调整课程章节栏宽度"
          aria-orientation="vertical"
          aria-valuemin={220}
          aria-valuemax={560}
          aria-valuenow={Math.round(sidebarWidth)}
          tabIndex={sidebarCollapsed ? -1 : 0}
          onPointerDown={(event) => {
            if (sidebarCollapsed) return;
            sidebarResizeRef.current = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startWidth: sidebarWidth
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const resize = sidebarResizeRef.current;
            if (!resize || resize.pointerId !== event.pointerId) return;
            setSidebarWidth(clampSidebarWidth(resize.startWidth + event.clientX - resize.startX));
          }}
          onPointerUp={(event) => {
            if (sidebarResizeRef.current?.pointerId === event.pointerId) {
              sidebarResizeRef.current = null;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={() => {
            sidebarResizeRef.current = null;
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            setSidebarWidth((width) => clampSidebarWidth(width + (event.key === "ArrowRight" ? 24 : -24)));
          }}
        >
          <span aria-hidden="true" />
        </div>
        {active ? <PdfViewer materialId={active.id} watermark={watermark} /> : <div className="panel">暂无教材</div>}
      </section>
    </main>
  );
}

"use client";

import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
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

  if (loading) return <div className="login-wrap">正在载入...</div>;

  if (!state) {
    return (
      <main className="login-wrap">
        <form className="login-box form-grid" onSubmit={login}>
          <div>
            <h1>电子教材登录</h1>
            <p className="muted">请输入报名手机号和本场课程固定密码。</p>
          </div>
          <label>
            手机号
            <input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" />
          </label>
          <label>
            课程密码
            <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button type="submit">登录查看教材</button>
          {choices.length ? (
            <div className="form-grid">
              <p className="muted">该手机号当前有多个有效场次，请选择：</p>
              {choices.map((choice) => (
                <button className="secondary" key={choice.id} onClick={(event) => login(event, choice.id)}>
                  {choice.title} {choice.city ? `｜${choice.city}` : ""}
                </button>
              ))}
            </div>
          ) : null}
        </form>
      </main>
    );
  }

  const active = state.materials.find((item) => item.id === activeMaterial);
  const watermark = `SIEMENS ${state.phone} ${state.event.title} ${new Date().toLocaleString()}`;

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <div className="brand">{state.course?.title || state.event.title}</div>
          <div className="muted">{state.event.title}</div>
        </div>
        <button className="secondary" onClick={logout} title="退出登录">
          <LogOut size={16} /> 退出
        </button>
      </header>
      <section className={`viewer-layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
        <aside className="sidebar">
          <button
            className="secondary icon-button sidebar-toggle"
            onClick={() => setSidebarCollapsed((value) => !value)}
            title={sidebarCollapsed ? "展开章节导览" : "收起章节导览"}
            aria-label={sidebarCollapsed ? "展开章节导览" : "收起章节导览"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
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
        {active ? <PdfViewer materialId={active.id} watermark={watermark} /> : <div className="panel">暂无教材</div>}
      </section>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Provider } from "@/lib/types";
import { useToast } from "@/components/Toast";

const FLAGS: [keyof Provider, string][] = [
  ["local", "本地"],
  ["supportsMask", "蒙版"],
  ["supportsSequence", "序列"],
  ["supportsCanvas", "画布"],
  ["requiresCredential", "需凭据"],
];

export function ProvidersView() {
  const { toast, toastView } = useToast();
  const [rows, setRows] = useState<Provider[]| null>(null);

  useEffect(() => {
    api<{ providers: Provider[] }>("/capabilities")
      .then((d) => setRows(d.providers))
      .catch((e: Error) => toast(e.message, true));
  }, [toast]);

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>能力表</h1>
          <p className="desc">
            每个 target 能承接什么，由能力注册表声明；编排阶段就能判断能不能满足这次请求，而不是发出去再报错。
          </p>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        {!rows ? (
          <div className="hint">载入中…</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>目标</th>
                <th>媒体</th>
                <th>域</th>
                {FLAGS.map(([, label]) => (
                  <th key={label}>{label}</th>
                ))}
                <th>备注</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{p.id}</b>
                    {p.label && <div className="hint">{p.label}</div>}
                  </td>
                  <td>{(p.media || []).join(" / ")}</td>
                  <td>{(p.domains || []).join(" / ") || "-"}</td>
                  {FLAGS.map(([key]) => (
                    <td key={key}>{p[key] ? "✓" : "—"}</td>
                  ))}
                  <td className="hint">{p.notes || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {toastView}
    </section>
  );
}

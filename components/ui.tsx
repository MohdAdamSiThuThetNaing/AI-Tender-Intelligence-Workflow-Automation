"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export async function send(url: string, data?: unknown, method = "POST") {
  const form = data instanceof FormData;
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      headers:
        form || method === "GET" ? {} : { "content-type": "application/json" },
      body:
        method === "GET" ? undefined : form ? data : JSON.stringify(data ?? {}),
    });
  } catch {
    throw new Error(
      "The server could not be reached. Check your connection and try again."
    );
  }
  if (r.status === 401 && !url.endsWith("/login")) {
    location.href = "/login";
    throw new Error("Please sign in.");
  }
  const j = await r.json().catch(() => null);
  if (!r.ok)
    throw Object.assign(
      new Error(j?.error?.message ?? "Something went wrong."),
      { status: r.status }
    );
  return j;
}
export const Fail = ({ text }: { text?: string }) => (
  <div role="alert">{text ? <p className="note bad">{text}</p> : null}</div>
);

export function Nav({
  name,
  role,
  admin,
}: {
  name: string;
  role: string;
  admin: boolean;
}) {
  const path = usePathname();
  const items = [
    ["/", "Today"],
    ["/register", "Register"],
    ["/assistant", "Assistant"],
    ...(admin ? [["/settings", "Settings"]] : []),
  ];
  return (
    <header className="top">
      <nav className="in" aria-label="Main">
        <span className="brand">AI Tender Intelligent Workflow Automation</span>
        {items.map(([h, l]) => (
          <Link key={h} href={h} aria-current={path === h ? "page" : undefined}>
            {l}
          </Link>
        ))}
        <span className="who">
          <span>
            {name}, {role}
          </span>
          <button
            onClick={() =>
              send("/api/logout").finally(() => {
                location.href = "/login";
              })
            }
          >
            Sign out
          </button>
        </span>
      </nav>
    </header>
  );
}

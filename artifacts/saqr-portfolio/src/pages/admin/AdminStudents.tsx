import { useEffect, useMemo, useState } from "react";
import { Search, Loader2, Mail, ShieldCheck, ShieldAlert } from "lucide-react";
import { useLanguage } from "@/i18n";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/** Read-only student roster: registrations, email verification, enrollments. */

type Student = {
  id: string;
  email: string | null;
  fullName: string | null;
  status: string;
  verified: boolean;
  createdAt: string;
  activeEnrollments: number;
  totalEnrollments: number;
};

export default function AdminStudents() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const isAr = lang === "ar";

  const [students, setStudents] = useState<Student[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    adminApi<{ students: Student[] }>("/api/admin/students")
      .then((d) => setStudents(d.students ?? []))
      .catch(() => setError(true));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students ?? [];
    return (students ?? []).filter(
      (s) =>
        (s.email ?? "").toLowerCase().includes(q) ||
        (s.fullName ?? "").toLowerCase().includes(q),
    );
  }, [students, query]);

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">
          {isAr ? "الطلاب" : "Students"}
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          {isAr
            ? "السجلات النشطة وحالة تفعيل البريد والتسجيلات."
            : "Registrations, email verification and enrollments."}
        </p>
      </div>

      <div className="relative mb-4 max-w-md">
        <Search
          className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isAr ? "بحث بالبريد أو الاسم…" : "Search by email or name…"}
          aria-label={isAr ? "بحث" : "Search"}
          className="w-full h-10 ps-9 pe-3 text-sm bg-background border border-border u-btn focus-visible:border-primary outline-none"
        />
      </div>

      {error && (
        <div className="border border-destructive/40 text-destructive text-sm px-4 py-3 u-btn">
          {isAr ? "تعذّر تحميل الطلاب." : "Could not load students."}
        </div>
      )}
      {students === null && !error && (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
          {isAr ? "جاري التحميل" : "Loading"}
        </div>
      )}
      {students !== null && filtered.length === 0 && (
        <div className="text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
          {students.length === 0
            ? isAr
              ? "لا يوجد طلاب بعد."
              : "No students yet."
            : isAr
              ? "لا نتائج مطابقة."
              : "No matches."}
        </div>
      )}

      {filtered.length > 0 && (
        <ul className="divide-y divide-border border border-border">
          {filtered.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="flex items-center justify-center h-9 w-9 bg-muted text-muted-foreground u-btn shrink-0 font-semibold">
                {(s.fullName || s.email || "?").slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block font-medium truncate">
                  {s.fullName || (isAr ? "بدون اسم" : "No name")}
                </span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                  <Mail className="h-3 w-3 shrink-0" aria-hidden />
                  {s.email ?? "—"}
                </span>
              </span>
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 u-btn shrink-0 ${
                  s.verified ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                }`}
              >
                {s.verified ? (
                  <ShieldCheck className="h-3 w-3" aria-hidden />
                ) : (
                  <ShieldAlert className="h-3 w-3" aria-hidden />
                )}
                {s.verified
                  ? isAr
                    ? "مُفعّل"
                    : "Verified"
                  : isAr
                    ? "غير مُفعّل"
                    : "Unverified"}
              </span>
              <span className="text-xs text-muted-foreground shrink-0">
                {s.activeEnrollments}/{s.totalEnrollments}{" "}
                {isAr ? "تسجيل" : "enrollments"}
              </span>
              <time
                dateTime={s.createdAt}
                className="font-mono text-[11px] text-muted-foreground shrink-0 hidden md:inline"
              >
                {new Date(s.createdAt).toLocaleDateString(isAr ? "ar-EG" : "en-GB")}
              </time>
            </li>
          ))}
        </ul>
      )}
    </AdminShell>
  );
}

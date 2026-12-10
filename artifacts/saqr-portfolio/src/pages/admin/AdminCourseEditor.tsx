import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";
import AdminLiveSettings from "./AdminLiveSettings";
import LessonVideoUpload from "./LessonVideoUpload";

// ── API shapes (mirror routes/admin-courses.ts) ──────────────────────────────

type LessonType = "video" | "text" | "quiz" | "assignment";

interface Attachment {
  id: string;
  kind: "file" | "link";
  name: string;
  url: string;
}

interface QuizOption {
  id?: string;
  text: string;
  isCorrect: boolean;
}

interface QuizQuestion {
  id?: string;
  prompt: string;
  points: number;
  options: QuizOption[];
}

interface Quiz {
  id: string;
  passingScore: number;
  questions: QuizQuestion[];
}

interface Assignment {
  id: string;
  instructions: string;
  maxScore: number;
}

interface Lesson {
  id: string;
  position: number;
  type: LessonType;
  title: string;
  content: string;
  durationSeconds: number | null;
  attachments: Attachment[];
  quiz: Quiz | null;
  assignment: Assignment | null;
}

interface Section {
  id: string;
  position: number;
  title: string;
  lessons: Lesson[];
}

interface CourseDetail {
  id: string;
  slug: string;
  status: "draft" | "published" | "archived";
  kind: "course" | "live";
  priceMinor: number;
  currency: string;
  thumbnailKey: string | null;
  capacity: number | null;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  translations: Array<{
    locale: "ar" | "en";
    title: string;
    description: string;
    audience?: string;
    outcomes?: string;
    requirements?: string;
    materials?: string;
  }>;
  sections: Section[];
  liveSessions: Array<{
    id: string;
    title: string;
    description: string;
    startsAt: string;
    endsAt: string;
    meetUrl: string | null;
    recordingUrl: string | null;
    position: number;
  }>;
}

// ── Small building blocks ────────────────────────────────────────────────────

const COPY_EMPTY = {
  audience: "",
  outcomes: "",
  requirements: "",
  materials: "",
};
type CopyExtra = typeof COPY_EMPTY;
const COPY_FIELDS: Array<{ key: keyof CopyExtra; ar: string; en: string }> = [
  { key: "audience", ar: "لمن هذه الدورة", en: "Who it's for" },
  { key: "outcomes", ar: "ماذا ستتعلّم (سطر لكل نقطة)", en: "What you'll learn (one line per point)" },
  { key: "requirements", ar: "المتطلبات", en: "Requirements" },
  { key: "materials", ar: "ما هو مشمول", en: "What's included" },
];

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {label}
      {children}
    </label>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30"
    >
      {children}
    </button>
  );
}

// ── Editor ───────────────────────────────────────────────────────────────────

export default function AdminCourseEditor() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const params = useParams<{ id: string }>();
  const courseId = params?.id ?? "";
  const c = t.admin.courses;

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(false);

  // Metadata draft state (saved via Save).
  const [titleAr, setTitleAr] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [descAr, setDescAr] = useState("");
  const [descEn, setDescEn] = useState("");
  // Purchase-journey copy: newline-separated lines, one object per locale.
  const [extraAr, setExtraAr] = useState(COPY_EMPTY);
  const [extraEn, setExtraEn] = useState(COPY_EMPTY);
  const [priceEgp, setPriceEgp] = useState("0");
  const [thumb, setThumb] = useState("");

  // Inline composers
  const [newSection, setNewSection] = useState("");
  const [newLessonIn, setNewLessonIn] = useState<string | null>(null);
  const [newLessonTitle, setNewLessonTitle] = useState("");
  const [newLessonType, setNewLessonType] = useState<LessonType>("text");

  const [openLesson, setOpenLesson] = useState<string | null>(null);

  const applyDetail = useCallback((detail: CourseDetail) => {
    setCourse(detail);
    const ar = detail.translations.find((x) => x.locale === "ar");
    const en = detail.translations.find((x) => x.locale === "en");
    setTitleAr(ar?.title ?? "");
    setTitleEn(en?.title ?? "");
    setDescAr(ar?.description ?? "");
    setDescEn(en?.description ?? "");
    setExtraAr({
      audience: ar?.audience ?? "",
      outcomes: ar?.outcomes ?? "",
      requirements: ar?.requirements ?? "",
      materials: ar?.materials ?? "",
    });
    setExtraEn({
      audience: en?.audience ?? "",
      outcomes: en?.outcomes ?? "",
      requirements: en?.requirements ?? "",
      materials: en?.materials ?? "",
    });
    setPriceEgp((detail.priceMinor / 100).toString());
    setThumb(detail.thumbnailKey ?? "");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi<{ course: CourseDetail }>(
        `/api/admin/courses/${courseId}`,
      );
      applyDetail(data.course);
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setLoading(false);
    }
  }, [courseId, applyDetail]);

  useEffect(() => {
    if (phase !== "authed" || !courseId) return;
    void load();
  }, [phase, courseId, load]);

  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      setSaved(false);
      try {
        await fn();
      } catch (err) {
        setError(err instanceof Error ? err.message : "error");
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const reload = async () => {
    const data = await adminApi<{ course: CourseDetail }>(
      `/api/admin/courses/${courseId}`,
    );
    applyDetail(data.course);
  };

  // ── Metadata ──────────────────────────────────────────────────────────────

  const saveMetadata = () =>
    run(async () => {
      const egp = Number(priceEgp);
      if (Number.isNaN(egp) || egp < 0) throw new Error("invalid_price");
      await adminApi(`/api/admin/courses/${courseId}`, {
        method: "PATCH",
        body: {
          priceMinor: Math.round(egp * 100),
          thumbnailKey: thumb.trim() || null,
          translations: {
            ar: { title: titleAr.trim(), description: descAr, ...extraAr },
            en: { title: titleEn.trim(), description: descEn, ...extraEn },
          },
        },
      });
      await reload();
      setSaved(true);
    });

  // ── Status transitions ────────────────────────────────────────────────────

  const transition = (action: "publish" | "unpublish" | "archive" | "unarchive") =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/${action}`, { method: "POST" });
      await reload();
    });

  // ── Sections ──────────────────────────────────────────────────────────────

  const addSection = () =>
    run(async () => {
      if (!newSection.trim()) return;
      await adminApi(`/api/admin/courses/${courseId}/sections`, {
        method: "POST",
        body: { title: newSection.trim() },
      });
      setNewSection("");
      await reload();
    });

  const renameSection = (sectionId: string, title: string) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/sections/${sectionId}`, {
        method: "PATCH",
        body: { title },
      });
      await reload();
    });

  const deleteSection = (sectionId: string) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/sections/${sectionId}`, {
        method: "DELETE",
      });
      await reload();
    });

  const moveSection = (index: number, dir: -1 | 1) => {
    if (!course) return;
    const ids = course.sections.map((s) => s.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/sections/reorder`, {
        method: "POST",
        body: { ids },
      });
      await reload();
    });
  };

  // ── Lessons ───────────────────────────────────────────────────────────────

  const addLesson = (sectionId: string) =>
    run(async () => {
      if (!newLessonTitle.trim()) return;
      await adminApi(`/api/admin/courses/${courseId}/sections/${sectionId}/lessons`, {
        method: "POST",
        body: { title: newLessonTitle.trim(), type: newLessonType },
      });
      setNewLessonIn(null);
      setNewLessonTitle("");
      setNewLessonType("text");
      await reload();
    });

  const patchLesson = (lessonId: string, body: Record<string, unknown>) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/lessons/${lessonId}`, {
        method: "PATCH",
        body,
      });
      await reload();
    });

  const deleteLesson = (lessonId: string) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/lessons/${lessonId}`, {
        method: "DELETE",
      });
      await reload();
    });

  const moveLesson = (section: Section, index: number, dir: -1 | 1) => {
    const ids = section.lessons.map((l) => l.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    run(async () => {
      await adminApi(
        `/api/admin/courses/${courseId}/sections/${section.id}/lessons/reorder`,
        { method: "POST", body: { ids } },
      );
      await reload();
    });
  };

  // ── Attachments ───────────────────────────────────────────────────────────

  const addAttachment = (lessonId: string, name: string, url: string) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/lessons/${lessonId}/attachments`, {
        method: "POST",
        body: { kind: "link", name: name.trim(), url: url.trim() },
      });
      await reload();
    });

  const deleteAttachment = (lessonId: string, attachmentId: string) =>
    run(async () => {
      await adminApi(
        `/api/admin/courses/${courseId}/lessons/${lessonId}/attachments/${attachmentId}`,
        { method: "DELETE" },
      );
      await reload();
    });

  // ── Quiz / assignment ─────────────────────────────────────────────────────

  const saveQuiz = (lessonId: string, quiz: Quiz) =>
    run(async () => {
      await adminApi(`/api/admin/courses/${courseId}/lessons/${lessonId}/quiz`, {
        method: "PUT",
        body: {
          passingScore: quiz.passingScore,
          questions: quiz.questions.map((q) => ({
            prompt: q.prompt,
            points: q.points,
            options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
          })),
        },
      });
      await reload();
      setSaved(true);
    });

  const saveAssignment = (lessonId: string, assignment: Assignment) =>
    run(async () => {
      await adminApi(
        `/api/admin/courses/${courseId}/lessons/${lessonId}/assignment`,
        {
          method: "PUT",
          body: {
            instructions: assignment.instructions,
            maxScore: assignment.maxScore,
          },
        },
      );
      await reload();
      setSaved(true);
    });

  // ── Render ────────────────────────────────────────────────────────────────

  if (phase === "loading" || loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  const canPublish = user?.adminRole === "owner";
  const status = course?.status ?? "draft";

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <Link to="/admin/courses" className="text-primary text-sm font-semibold hover:underline">
        ← {c.back}
      </Link>

      {!course ? (
        <div className="mt-6 text-sm text-destructive">{c.loadError}</div>
      ) : (
        <>
          {/* Header: status + actions */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mt-3 mb-6">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold">
                {course.translations.find((x) => x.locale === lang)?.title ||
                  course.translations[0]?.title ||
                  course.slug}
              </h1>
              <div className="flex items-center gap-3 mt-2">
                <span className="text-xs text-muted-foreground" dir="ltr">
                  /{course.slug}
                </span>
                <span className="text-[11px] font-semibold border border-border rounded-full px-2.5 py-0.5">
                  {c.status[status]}
                </span>
                {saved && (
                  <span className="text-[11px] font-semibold text-primary">{c.saved}</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={saveMetadata} disabled={busy}>
                {c.save}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPreview((v) => !v)}
              >
                {preview ? c.previewHide : c.preview}
              </Button>
              {canPublish && status === "draft" && (
                <Button size="sm" onClick={() => transition("publish")} disabled={busy}>
                  {c.publish}
                </Button>
              )}
              {canPublish && status === "published" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => transition("unpublish")}
                  disabled={busy}
                >
                  {c.unpublish}
                </Button>
              )}
              {canPublish && status !== "archived" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => transition("archive")}
                  disabled={busy}
                >
                  {c.archive}
                </Button>
              )}
              {canPublish && status === "archived" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => transition("unarchive")}
                  disabled={busy}
                >
                  {c.unarchive}
                </Button>
              )}
            </div>
          </div>

          {!canPublish && (
            <p className="mb-4 text-xs text-muted-foreground">{c.noPermission}</p>
          )}

          {error && (
            <div className="mb-4 text-sm text-destructive border border-destructive/40 rounded-md px-3 py-2">
              {error === "missing_metadata"
                ? `${c.actionError} (missing_metadata)`
                : error === "forbidden"
                  ? c.noPermission
                  : c.actionError}
            </div>
          )}

          {/* Preview: read-only student-facing outline */}
          {preview && (
            <div className="glass-card p-5 mb-6">
              <h2 className="font-semibold mb-3">{c.preview}</h2>
              {course.sections.length === 0 ? (
                <p className="text-sm text-muted-foreground">{c.empty}</p>
              ) : (
                <ol className="space-y-3">
                  {course.sections.map((s, i) => (
                    <li key={s.id}>
                      <p className="font-medium text-sm">
                        {i + 1}. {s.title}
                      </p>
                      <ol className="ms-5 mt-1 space-y-0.5">
                        {s.lessons.map((l) => (
                          <li key={l.id} className="text-sm text-muted-foreground">
                            • {l.title}{" "}
                            <span className="text-[11px] opacity-70">
                              ({c.types[l.type]})
                            </span>
                          </li>
                        ))}
                      </ol>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Metadata */}
          <div className="glass-card p-5 mb-6 grid gap-4 grid-cols-1 sm:grid-cols-2">
            <Field label={c.titleAr}>
              <Input
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                dir="rtl"
              />
            </Field>
            <Field label={c.titleEn}>
              <Input
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                dir="ltr"
              />
            </Field>
            <Field label={c.descAr}>
              <Textarea
                value={descAr}
                onChange={(e) => setDescAr(e.target.value)}
                dir="rtl"
                rows={3}
              />
            </Field>
            <Field label={c.descEn}>
              <Textarea
                value={descEn}
                onChange={(e) => setDescEn(e.target.value)}
                dir="ltr"
                rows={3}
              />
            </Field>

            {/* Purchase-journey copy: AR + EN per field, one line per point. */}
            {COPY_FIELDS.map((f) => (
              <Field key={f.key} label={`${f.ar} · ${f.en}`}>
                <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 sm:col-span-2">
                  <Textarea
                    value={extraAr[f.key]}
                    onChange={(e) =>
                      setExtraAr((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    dir="rtl"
                    rows={3}
                    placeholder={f.ar}
                  />
                  <Textarea
                    value={extraEn[f.key]}
                    onChange={(e) =>
                      setExtraEn((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    dir="ltr"
                    rows={3}
                    placeholder={f.en}
                  />
                </div>
              </Field>
            ))}
            <Field label={c.price}>
              <Input
                value={priceEgp}
                onChange={(e) => setPriceEgp(e.target.value)}
                type="number"
                min="0"
                step="0.01"
              />
              <span className="text-xs text-muted-foreground">{c.priceHint}</span>
            </Field>
            <Field label={c.thumbnail}>
              <Input
                value={thumb}
                onChange={(e) => setThumb(e.target.value)}
                type="url"
                placeholder="https://…"
              />
              <span className="text-xs text-muted-foreground">{c.thumbnailHint}</span>
            </Field>
          </div>

          {/* Live program settings (M6): capacity, window, schedule, seats */}
          {course.kind === "live" && (
            <AdminLiveSettings course={course} onChanged={reload} />
          )}

          {/* Sections */}
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">{c.sections}</h2>
          </div>

          <div className="flex gap-2 mb-5">
            <Input
              value={newSection}
              onChange={(e) => setNewSection(e.target.value)}
              placeholder={c.sectionTitlePlaceholder}
              onKeyDown={(e) => e.key === "Enter" && void addSection()}
            />
            <Button size="sm" onClick={() => void addSection()} disabled={busy}>
              <Plus className="h-4 w-4" aria-hidden />
            </Button>
          </div>

          <div className="space-y-4">
            {course.sections.map((section, si) => (
              <div key={section.id} className="glass-card p-4">
                <div className="flex items-center gap-2">
                  <Input
                    defaultValue={section.title}
                    onBlur={(e) => {
                      if (e.target.value !== section.title) {
                        void renameSection(section.id, e.target.value);
                      }
                    }}
                    className="font-semibold"
                  />
                  <IconBtn
                    label={c.moveUp}
                    onClick={() => moveSection(si, -1)}
                    disabled={si === 0 || busy}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  </IconBtn>
                  <IconBtn
                    label={c.moveDown}
                    onClick={() => moveSection(si, 1)}
                    disabled={si === course.sections.length - 1 || busy}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </IconBtn>
                  <IconBtn
                    label={c.delete}
                    onClick={() => void deleteSection(section.id)}
                    disabled={busy}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </IconBtn>
                </div>

                {/* Lessons */}
                <ul className="mt-3 space-y-2">
                  {section.lessons.map((lesson, li) => (
                    <li key={lesson.id} className="border border-border rounded-md">
                      <div className="flex items-center gap-2 px-3 py-2">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenLesson(openLesson === lesson.id ? null : lesson.id)
                          }
                          className="flex items-center gap-2 flex-1 text-start min-w-0"
                        >
                          {openLesson === lesson.id ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          )}
                          <span className="text-sm truncate">{lesson.title}</span>
                          <span className="text-[11px] text-muted-foreground border border-border rounded-full px-2 py-0.5 shrink-0">
                            {c.types[lesson.type]}
                          </span>
                        </button>
                        <IconBtn
                          label={c.moveUp}
                          onClick={() => moveLesson(section, li, -1)}
                          disabled={li === 0 || busy}
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden />
                        </IconBtn>
                        <IconBtn
                          label={c.moveDown}
                          onClick={() => moveLesson(section, li, 1)}
                          disabled={li === section.lessons.length - 1 || busy}
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden />
                        </IconBtn>
                        <IconBtn
                          label={c.delete}
                          onClick={() => void deleteLesson(lesson.id)}
                          disabled={busy}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </IconBtn>
                      </div>

                      {openLesson === lesson.id && (
                        <LessonEditor
                          course={course}
                          lesson={lesson}
                          busy={busy}
                          patch={(body) => patchLesson(lesson.id, body)}
                          deleteAttachment={(aid) =>
                            deleteAttachment(lesson.id, aid)
                          }
                          addAttachment={(name, url) =>
                            addAttachment(lesson.id, name, url)
                          }
                          saveQuiz={(quiz) => saveQuiz(lesson.id, quiz)}
                          saveAssignment={(a) => saveAssignment(lesson.id, a)}
                          c={c}
                        />
                      )}
                    </li>
                  ))}
                </ul>

                {/* Add lesson */}
                {newLessonIn === section.id ? (
                  <div className="flex gap-2 mt-3">
                    <Input
                      value={newLessonTitle}
                      onChange={(e) => setNewLessonTitle(e.target.value)}
                      placeholder={c.lessonTitlePlaceholder}
                      onKeyDown={(e) => e.key === "Enter" && void addLesson(section.id)}
                    />
                    <select
                      value={newLessonType}
                      onChange={(e) => setNewLessonType(e.target.value as LessonType)}
                      className="h-10 rounded-md border border-border bg-background px-2 text-sm"
                      aria-label={c.type}
                    >
                      <option value="text">{c.types.text}</option>
                      <option value="video">{c.types.video}</option>
                      <option value="quiz">{c.types.quiz}</option>
                      <option value="assignment">{c.types.assignment}</option>
                    </select>
                    <Button size="sm" onClick={() => void addLesson(section.id)} disabled={busy}>
                      {c.create}
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    onClick={() => {
                      setNewLessonIn(section.id);
                      setNewLessonTitle("");
                      setNewLessonType("text");
                    }}
                  >
                    <Plus className="h-4 w-4 me-1.5" aria-hidden />
                    {c.addLesson}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </AdminShell>
  );
}

// ── Lesson body editor (content, attachments, quiz, assignment) ──────────────

interface LessonEditorProps {
  course: CourseDetail;
  lesson: Lesson;
  busy: boolean;
  patch: (body: Record<string, unknown>) => Promise<void>;
  addAttachment: (name: string, url: string) => Promise<void>;
  deleteAttachment: (attachmentId: string) => Promise<void>;
  saveQuiz: (quiz: Quiz) => Promise<void>;
  saveAssignment: (assignment: Assignment) => Promise<void>;
  c: (typeof import("@/i18n").translations)["en"]["admin"]["courses"];
}

function LessonEditor({
  lesson,
  busy,
  patch,
  addAttachment,
  deleteAttachment,
  saveQuiz,
  saveAssignment,
  c,
}: LessonEditorProps) {
  const [title, setTitle] = useState(lesson.title);
  const [type, setType] = useState<LessonType>(lesson.type);
  const [content, setContent] = useState(lesson.content);
  const [duration, setDuration] = useState(
    lesson.durationSeconds !== null ? String(Math.round(lesson.durationSeconds / 60)) : "",
  );
  const [attName, setAttName] = useState("");
  const [attUrl, setAttUrl] = useState("");
  const [quiz, setQuiz] = useState<Quiz>(
    lesson.quiz ?? {
      id: "",
      passingScore: 60,
      questions: [
        { prompt: "", points: 1, options: [
          { text: "", isCorrect: true },
          { text: "", isCorrect: false },
        ] },
      ],
    },
  );
  const [assignment, setAssignment] = useState<Assignment>(
    lesson.assignment ?? { id: "", instructions: "", maxScore: 100 },
  );

  const saveLessonFields = () =>
    patch({
      title: title.trim() || lesson.title,
      type,
      content,
      durationSeconds: duration === "" ? null : Math.round(Number(duration) * 60),
    });

  return (
    <div className="border-t border-border p-3 space-y-4 bg-background/40">
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
        <Field label={c.lessonTitlePlaceholder}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={c.type}>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as LessonType)}
            className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          >
            <option value="text">{c.types.text}</option>
            <option value="video">{c.types.video}</option>
            <option value="quiz">{c.types.quiz}</option>
            <option value="assignment">{c.types.assignment}</option>
          </select>
        </Field>
        {type === "video" && (
          <Field label={c.durationMinutes}>
            <Input
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              type="number"
              min="0"
            />
          </Field>
        )}
      </div>

      {type === "video" && <LessonVideoUpload lessonId={lesson.id} disabled={busy} />}

      {type === "text" && (
        <Field label={c.content}>
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={4}
          />
        </Field>
      )}

      <Button size="sm" variant="outline" onClick={() => void saveLessonFields()} disabled={busy}>
        {c.save}
      </Button>

      {/* Attachments */}
      <div>
        <h3 className="text-sm font-semibold mb-2">{c.attachments}</h3>
        <ul className="space-y-1.5 mb-2">
          {lesson.attachments.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-sm">
              <a
                href={a.url}
                target="_blank"
                rel="noreferrer noopener"
                className="text-primary hover:underline truncate"
              >
                {a.name}
              </a>
              <button
                type="button"
                aria-label={c.delete}
                onClick={() => void deleteAttachment(a.id)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Input
            value={attName}
            onChange={(e) => setAttName(e.target.value)}
            placeholder={c.attachmentName}
            className="max-w-[10rem]"
          />
          <Input
            value={attUrl}
            onChange={(e) => setAttUrl(e.target.value)}
            placeholder={c.attachmentUrl}
            type="url"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !attName.trim() || !attUrl.trim()}
            onClick={async () => {
              await addAttachment(attName, attUrl);
              setAttName("");
              setAttUrl("");
            }}
          >
            <Plus className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>

      {/* Quiz */}
      {type === "quiz" && (
        <div>
          <h3 className="text-sm font-semibold mb-2">{c.quiz}</h3>
          <Field label={c.passingScore}>
            <Input
              type="number"
              min="0"
              max="100"
              value={quiz.passingScore}
              onChange={(e) =>
                setQuiz({ ...quiz, passingScore: Number(e.target.value) })
              }
              className="max-w-[8rem]"
            />
          </Field>

          {quiz.questions.map((q, qi) => (
            <div key={qi} className="border border-border rounded-md p-3 mt-3">
              <div className="flex gap-2 items-start">
                <Input
                  value={q.prompt}
                  placeholder={c.question}
                  onChange={(e) => {
                    const questions = [...quiz.questions];
                    questions[qi] = { ...q, prompt: e.target.value };
                    setQuiz({ ...quiz, questions });
                  }}
                />
                <Input
                  type="number"
                  min="1"
                  value={q.points}
                  title={c.points}
                  onChange={(e) => {
                    const questions = [...quiz.questions];
                    questions[qi] = { ...q, points: Number(e.target.value) };
                    setQuiz({ ...quiz, questions });
                  }}
                  className="max-w-[5rem]"
                />
                <button
                  type="button"
                  aria-label={c.delete}
                  disabled={quiz.questions.length <= 1}
                  onClick={() =>
                    setQuiz({
                      ...quiz,
                      questions: quiz.questions.filter((_, i) => i !== qi),
                    })
                  }
                  className="p-2 text-muted-foreground hover:text-destructive disabled:opacity-30"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>

              <ul className="mt-2 space-y-1.5">
                {q.options.map((o, oi) => (
                  <li key={oi} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={o.isCorrect}
                      aria-label={c.correct}
                      onChange={() => {
                        const questions = [...quiz.questions];
                        const options = q.options.map((opt, i) => ({
                          ...opt,
                          // Radio-style semantics: one correct answer per option set.
                          isCorrect: i === oi ? !o.isCorrect : opt.isCorrect,
                        }));
                        questions[qi] = { ...q, options };
                        setQuiz({ ...quiz, questions });
                      }}
                      className="h-4 w-4"
                    />
                    <Input
                      value={o.text}
                      onChange={(e) => {
                        const questions = [...quiz.questions];
                        const options = [...q.options];
                        options[oi] = { ...o, text: e.target.value };
                        questions[qi] = { ...q, options };
                        setQuiz({ ...quiz, questions });
                      }}
                    />
                    <button
                      type="button"
                      aria-label={c.delete}
                      disabled={q.options.length <= 2}
                      onClick={() => {
                        const questions = [...quiz.questions];
                        questions[qi] = {
                          ...q,
                          options: q.options.filter((_, i) => i !== oi),
                        };
                        setQuiz({ ...quiz, questions });
                      }}
                      className="p-1.5 text-muted-foreground hover:text-destructive disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>

              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => {
                  const questions = [...quiz.questions];
                  questions[qi] = {
                    ...q,
                    options: [...q.options, { text: "", isCorrect: false }],
                  };
                  setQuiz({ ...quiz, questions });
                }}
              >
                <Plus className="h-4 w-4 me-1" aria-hidden />
                {c.addOption}
              </Button>
            </div>
          ))}

          <div className="flex gap-2 mt-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setQuiz({
                  ...quiz,
                  questions: [
                    ...quiz.questions,
                    {
                      prompt: "",
                      points: 1,
                      options: [
                        { text: "", isCorrect: true },
                        { text: "", isCorrect: false },
                      ],
                    },
                  ],
                })
              }
            >
              <Plus className="h-4 w-4 me-1" aria-hidden />
              {c.addQuestion}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void saveQuiz(quiz)}
            >
              {c.saveQuiz}
            </Button>
          </div>
        </div>
      )}

      {/* Assignment */}
      {type === "assignment" && (
        <div>
          <h3 className="text-sm font-semibold mb-2">{c.assignment}</h3>
          <Field label={c.instructions}>
            <Textarea
              value={assignment.instructions}
              onChange={(e) =>
                setAssignment({ ...assignment, instructions: e.target.value })
              }
              rows={3}
            />
          </Field>
          <div className="flex items-end gap-3 mt-2">
            <Field label={c.maxScore}>
              <Input
                type="number"
                min="1"
                value={assignment.maxScore}
                onChange={(e) =>
                  setAssignment({ ...assignment, maxScore: Number(e.target.value) })
                }
                className="max-w-[8rem]"
              />
            </Field>
            <Button
              size="sm"
              disabled={busy || !assignment.instructions.trim()}
              onClick={() => void saveAssignment(assignment)}
            >
              {c.saveAssignment}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

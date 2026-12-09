import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock3,
  Download,
  Film,
  Layers,
  Loader2,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Video,
  X,
} from "lucide-react";
import { supabase, ARTWORKS_BUCKET } from "@/lib/supabase";
import { getDeviceId } from "@/lib/device";
import { lessonQuizScore, type LessonPlan, type SavedLesson } from "@/lib/lessons";

const STORAGE_KEY = "atelier_lessons_v1";
const SIGNED_URL_TTL = 60 * 60 * 24 * 7;

interface LessonStudioProps {
  open: boolean;
  onClose: () => void;
  artworkBase64?: string | null;
  artworkMimeType?: string | null;
  critique?: string | null;
  medium?: string;
  profilePrompt?: string;
  notes?: string;
}

interface ApiErrorShape {
  error?: string;
}

async function responseError(response: Response): Promise<Error> {
  const data = (await response.json().catch(() => null)) as ApiErrorShape | null;
  return new Error(data?.error || `The lesson service returned an error (${response.status}).`);
}

function isSavedLesson(value: unknown): value is SavedLesson {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SavedLesson>;
  return Boolean(
    item.id &&
    item.title &&
    Array.isArray(item.materials) &&
    Array.isArray(item.steps) &&
    Array.isArray(item.quiz) &&
    item.videoStatus,
  );
}

export default function LessonStudio({
  open,
  onClose,
  artworkBase64,
  artworkMimeType,
  critique,
  medium,
  profilePrompt,
  notes,
}: LessonStudioProps) {
  const [lessons, setLessons] = useState<SavedLesson[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [source, setSource] = useState<"artwork" | "topic">(artworkBase64 ? "artwork" : "topic");
  const [topic, setTopic] = useState("");
  const [planLoading, setPlanLoading] = useState(false);
  const [videoStarting, setVideoStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});
  const savingJobs = useRef(new Set<string>());

  const selected = lessons.find((lesson) => lesson.id === selectedId) ?? null;
  const activeJob = lessons.find(
    (lesson) =>
      lesson.videoJobId &&
      !lesson.videoPath &&
      (lesson.videoStatus === "queued" || lesson.videoStatus === "in_progress"),
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const restored = parsed.filter(isSavedLesson).slice(0, 30);
          setLessons(restored);
          const pending = restored.find(
            (lesson) =>
              lesson.videoJobId &&
              !lesson.videoPath &&
              (lesson.videoStatus === "queued" || lesson.videoStatus === "in_progress"),
          );
          setSelectedId((pending ?? restored[0])?.id ?? null);
        }
      }
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lessons.slice(0, 30)));
    } catch {
      // Lesson creation still works when browser storage is full or unavailable.
    }
  }, [hydrated, lessons]);

  useEffect(() => {
    if (artworkBase64) setSource("artwork");
  }, [artworkBase64]);

  useEffect(() => {
    setAnswers({});
    setQuizSubmitted(false);
    setError(null);
  }, [selectedId]);

  const updateLesson = useCallback((id: string, patch: Partial<SavedLesson>) => {
    setLessons((current) =>
      current.map((lesson) => (lesson.id === id ? { ...lesson, ...patch } : lesson)),
    );
  }, []);

  const videoPaths = lessons.map((lesson) => lesson.videoPath || "").join("|");
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const paths = lessons.filter((lesson) => lesson.videoPath);
    Promise.all(
      paths.map(async (lesson) => {
        if (!lesson.videoPath || videoUrls[lesson.videoPath]) return null;
        const { data } = await supabase.storage
          .from(ARTWORKS_BUCKET)
          .createSignedUrl(lesson.videoPath, SIGNED_URL_TTL);
        return data?.signedUrl ? ([lesson.videoPath, data.signedUrl] as const) : null;
      }),
    ).then((urls) => {
      if (cancelled) return;
      setVideoUrls((current) => {
        const next = { ...current };
        for (const entry of urls) if (entry) next[entry[0]] = entry[1];
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // videoUrls is intentionally read as a cache; paths are the refresh trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, videoPaths]);

  const saveVideo = useCallback(
    async (lessonId: string, jobId: string) => {
      if (savingJobs.current.has(jobId)) return;
      savingJobs.current.add(jobId);
      try {
        const response = await fetch(`/api/lessons?jobId=${encodeURIComponent(jobId)}&download=1`);
        if (!response.ok) throw await responseError(response);
        const blob = await response.blob();
        if (!blob.size)
          throw new Error("The finished video was empty. Please try saving it again.");

        const path = `lessons/${getDeviceId()}/${jobId}.mp4`;
        const { error: uploadError } = await supabase.storage
          .from(ARTWORKS_BUCKET)
          .upload(path, blob, {
            contentType: blob.type || "video/mp4",
            cacheControl: "31536000",
            upsert: true,
          });
        if (uploadError) throw uploadError;

        const { data, error: signedError } = await supabase.storage
          .from(ARTWORKS_BUCKET)
          .createSignedUrl(path, SIGNED_URL_TTL);
        if (signedError || !data?.signedUrl)
          throw signedError || new Error("Could not prepare video playback.");

        updateLesson(lessonId, {
          videoPath: path,
          videoStatus: "completed",
          videoProgress: 100,
          videoError: undefined,
        });
        setVideoUrls((current) => ({ ...current, [path]: data.signedUrl }));
      } catch (caught) {
        updateLesson(lessonId, {
          videoStatus: "completed",
          videoProgress: 100,
          videoError:
            caught instanceof Error
              ? `The video is ready, but saving failed: ${caught.message}`
              : "The video is ready, but saving failed. Please try again.",
        });
      } finally {
        savingJobs.current.delete(jobId);
      }
    },
    [updateLesson],
  );

  const selectedJobId = selected?.videoJobId;
  const selectedVideoPath = selected?.videoPath;
  const selectedVideoStatus = selected?.videoStatus;
  useEffect(() => {
    if (
      !open ||
      !selectedId ||
      !selectedJobId ||
      selectedVideoPath ||
      selectedVideoStatus === "failed" ||
      selectedVideoStatus === "completed"
    ) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/lessons?jobId=${encodeURIComponent(selectedJobId)}`);
        if (!response.ok) throw await responseError(response);
        const data = (await response.json()) as {
          job: {
            status: SavedLesson["videoStatus"];
            progress: number;
            error?: { message: string };
          };
        };
        if (cancelled) return;
        updateLesson(selectedId, {
          videoStatus: data.job.status,
          videoProgress: Math.round(data.job.progress),
          videoError: data.job.error?.message,
        });
        if (data.job.status === "completed") {
          void saveVideo(selectedId, selectedJobId);
          return;
        }
        if (data.job.status === "failed") return;
        timer = setTimeout(poll, 4000);
      } catch (caught) {
        if (cancelled) return;
        updateLesson(selectedId, {
          videoError: caught instanceof Error ? caught.message : "Could not check video progress.",
        });
        timer = setTimeout(poll, 8000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    open,
    selectedId,
    selectedJobId,
    selectedVideoPath,
    selectedVideoStatus,
    saveVideo,
    updateLesson,
  ]);

  const startVideo = useCallback(
    async (lessonId: string, videoPrompt: string) => {
      setVideoStarting(true);
      setError(null);
      updateLesson(lessonId, { videoStatus: "queued", videoProgress: 0, videoError: undefined });
      try {
        const response = await fetch("/api/lessons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "video",
            videoPrompt,
            artworkBase64: source === "artwork" ? artworkBase64 : undefined,
            artworkMimeType: source === "artwork" ? artworkMimeType : undefined,
          }),
        });
        if (!response.ok) throw await responseError(response);
        const data = (await response.json()) as {
          job: { id: string; status: SavedLesson["videoStatus"]; progress: number };
        };
        updateLesson(lessonId, {
          videoJobId: data.job.id,
          videoStatus: data.job.status,
          videoProgress: Math.round(data.job.progress),
          videoError: undefined,
        });
      } catch (caught) {
        updateLesson(lessonId, {
          videoStatus: "failed",
          videoError: caught instanceof Error ? caught.message : "The video could not be started.",
        });
      } finally {
        setVideoStarting(false);
      }
    },
    [artworkBase64, artworkMimeType, source, updateLesson],
  );

  const generateLesson = async () => {
    const cleanTopic = topic.trim();
    if (source === "topic" && !cleanTopic) {
      setError("Type a skill or topic you want to practice first.");
      return;
    }
    if (source === "artwork" && !artworkBase64) {
      setError("Upload an artwork first, or choose a typed topic instead.");
      return;
    }

    setPlanLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "plan",
          topic: cleanTopic || undefined,
          artworkBase64: source === "artwork" ? artworkBase64 : undefined,
          artworkMimeType: source === "artwork" ? artworkMimeType : undefined,
          critique: source === "artwork" ? critique : undefined,
          medium,
          profilePrompt,
          notes,
        }),
      });
      if (!response.ok) throw await responseError(response);
      const data = (await response.json()) as { lesson: LessonPlan };
      const lesson: SavedLesson = {
        ...data.lesson,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        videoStatus: "not_started",
        videoProgress: 0,
        completedSteps: [],
      };
      setLessons((current) => [lesson, ...current].slice(0, 30));
      setSelectedId(lesson.id);
      setTopic("");
      setPlanLoading(false);
      await startVideo(lesson.id, lesson.videoPrompt);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The lesson could not be created.");
      setPlanLoading(false);
    }
  };

  const score = useMemo(
    () => (selected ? lessonQuizScore(selected, answers) : 0),
    [selected, answers],
  );
  const allAnswered = selected
    ? selected.quiz.every((_, index) => answers[index] !== undefined)
    : false;

  const submitQuiz = () => {
    if (!selected || !allAnswered) return;
    setQuizSubmitted(true);
    updateLesson(selected.id, {
      bestScore: Math.max(selected.bestScore ?? 0, score),
      quizCompleted: true,
    });
  };

  const toggleStep = (index: number) => {
    if (!selected) return;
    const completed = selected.completedSteps.includes(index)
      ? selected.completedSteps.filter((step) => step !== index)
      : [...selected.completedSteps, index];
    updateLesson(selected.id, { completedSteps: completed });
  };

  if (!open) return null;
  const busy = planLoading || videoStarting;
  const videoBlocked = Boolean(activeJob && activeJob.id !== selectedId);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lesson-studio-title"
    >
      <div className="absolute inset-0 bg-deep-earth/60 backdrop-blur-sm" />
      <motion.div
        initial={{ scale: 0.97, y: 18 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.98, opacity: 0 }}
        transition={{ type: "spring", stiffness: 280, damping: 26 }}
        onClick={(event) => event.stopPropagation()}
        className="relative bg-cream rounded-3xl shadow-card-warm border border-sand/50 w-full max-w-5xl max-h-[94vh] overflow-hidden flex flex-col"
      >
        <div className="bg-gradient-to-r from-pastel-sky/70 via-pastel-lavender/60 to-pastel-amber/50 px-5 sm:px-7 py-4 border-b border-sand/50 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-accent-sky via-accent-lavender to-accent-coral flex items-center justify-center shadow-sticker fx-halo">
              <Video size={21} className="text-cream" />
            </div>
            <div>
              <h2
                id="lesson-studio-title"
                className="font-display text-xl font-bold text-deep-earth"
              >
                AI Lesson Studio
              </h2>
              <p className="text-xs text-muted-brown">
                Watch a technique, make something, then check your understanding
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-cream/60 text-muted-brown hover:text-deep-earth"
            aria-label="Close lesson studio"
          >
            <X size={19} />
          </button>
        </div>

        <div className="overflow-y-auto scroll-warm p-4 sm:p-7">
          <section className="rounded-3xl border border-accent-sky/20 bg-gradient-to-br from-pastel-sky/35 via-cream/70 to-pastel-lavender/30 p-5 sm:p-6 shadow-card-soft">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-accent-sky mb-2">
                  <Sparkles size={13} /> Your personal workshop
                </div>
                <h3 className="font-display text-2xl font-bold text-deep-earth">
                  What should we practice?
                </h3>
                <p className="text-sm text-muted-brown mt-1">
                  One click creates a video demonstration, a full practice plan and a four-question
                  quiz.
                </p>
              </div>
              {selected && (
                <button
                  onClick={() => setSelectedId(null)}
                  className="self-start text-xs font-semibold text-accent-sky bg-cream/70 border border-accent-sky/20 rounded-full px-3 py-1.5"
                >
                  + New lesson
                </button>
              )}
            </div>

            <div className="flex gap-2 mt-5" role="tablist" aria-label="Lesson starting point">
              <button
                role="tab"
                aria-selected={source === "artwork"}
                disabled={!artworkBase64}
                onClick={() => setSource("artwork")}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-40 ${
                  source === "artwork"
                    ? "bg-accent-sky text-cream shadow-sticker"
                    : "bg-cream/70 text-muted-brown border border-sand/40"
                }`}
              >
                <Palette size={13} /> My current artwork
              </button>
              <button
                role="tab"
                aria-selected={source === "topic"}
                onClick={() => setSource("topic")}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  source === "topic"
                    ? "bg-accent-lavender text-cream shadow-sticker"
                    : "bg-cream/70 text-muted-brown border border-sand/40"
                }`}
              >
                <BookOpenCheck size={13} /> Any art topic
              </button>
            </div>

            <label
              htmlFor="lesson-topic"
              className="block text-xs font-semibold text-deep-earth mt-4 mb-1.5"
            >
              {source === "artwork" ? "Add a focus (optional)" : "Lesson topic"}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="lesson-topic"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                maxLength={300}
                placeholder={
                  source === "artwork"
                    ? "For example: help me improve the lighting"
                    : "For example: mix natural skin tones with gouache"
                }
                className="flex-1 rounded-2xl border border-sand/60 bg-cream/85 px-4 py-3 text-sm text-deep-earth placeholder:text-warm-taupe/70 outline-none focus:border-accent-sky"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !busy && !activeJob) void generateLesson();
                }}
              />
              <button
                onClick={() => void generateLesson()}
                disabled={busy || Boolean(activeJob)}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-accent-amber via-accent-coral to-accent-rose text-cream font-semibold text-sm px-5 py-3 shadow-card-color disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {busy ? <Loader2 size={17} className="animate-spin" /> : <Film size={17} />}
                {planLoading
                  ? "Designing lesson…"
                  : videoStarting
                    ? "Starting video…"
                    : "Create video lesson"}
              </button>
            </div>
            {activeJob && (
              <p className="text-xs text-accent-sky mt-3 flex items-center gap-1.5">
                <Loader2 size={12} className="animate-spin" /> One AI video is already being made.
                Its lesson is open below; you can read and practise while you wait.
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="mt-3 rounded-xl bg-pastel-rose/45 border border-accent-rose/30 px-4 py-2.5 text-xs text-accent-rose"
              >
                {error}
              </p>
            )}
          </section>

          {lessons.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-4" aria-label="Saved lessons">
              {lessons.map((lesson) => (
                <button
                  key={lesson.id}
                  onClick={() => setSelectedId(lesson.id)}
                  className={`shrink-0 max-w-52 truncate rounded-full px-3.5 py-2 text-xs font-semibold border transition-colors ${
                    selectedId === lesson.id
                      ? "bg-pastel-amber/70 border-accent-amber/40 text-deep-earth"
                      : "bg-cream/60 border-sand/40 text-muted-brown hover:text-deep-earth"
                  }`}
                >
                  {lesson.title}
                </button>
              ))}
            </div>
          )}

          <AnimatePresence mode="wait">
            {selected && (
              <motion.div
                key={selected.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-5"
              >
                <section className="rounded-3xl border border-sand/50 bg-cream/80 overflow-hidden shadow-card-soft">
                  <div className="p-5 sm:p-6 border-b border-sand/40">
                    <div className="flex flex-wrap items-center gap-2 mb-2 text-[11px] font-semibold text-muted-brown">
                      <span className="rounded-full bg-pastel-sage/50 text-accent-sage px-2.5 py-1">
                        {selected.difficulty}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-pastel-amber/50 text-accent-amber-deep px-2.5 py-1">
                        <Clock3 size={11} /> {selected.duration}
                      </span>
                      {selected.quizCompleted && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-pastel-lavender/60 text-accent-lavender px-2.5 py-1">
                          <Trophy size={11} /> Best quiz: {selected.bestScore ?? 0}/
                          {selected.quiz.length}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-deep-earth">
                      {selected.title}
                    </h3>
                    <p className="text-sm text-muted-brown leading-relaxed mt-2">
                      {selected.summary}
                    </p>
                  </div>

                  <div className="aspect-video bg-deep-earth/90 relative flex items-center justify-center">
                    {selected.videoPath && videoUrls[selected.videoPath] ? (
                      <video
                        src={videoUrls[selected.videoPath]}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-contain"
                        aria-label={`AI demonstration for ${selected.title}`}
                      />
                    ) : selected.videoStatus === "queued" ||
                      selected.videoStatus === "in_progress" ? (
                      <div className="w-full max-w-md px-8 text-center">
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-cream/10 flex items-center justify-center mb-4">
                          <Loader2 size={26} className="animate-spin text-pastel-amber" />
                        </div>
                        <p className="font-display text-xl text-cream font-semibold">
                          Making your hands-on demonstration
                        </p>
                        <p className="text-sm text-cream/70 mt-2">
                          The video takes a few minutes. Your written lesson and quiz are ready
                          below.
                        </p>
                        <div
                          className="h-2 rounded-full bg-cream/15 overflow-hidden mt-5"
                          role="progressbar"
                          aria-valuenow={selected.videoProgress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-accent-amber to-accent-coral transition-all"
                            style={{ width: `${Math.max(4, selected.videoProgress)}%` }}
                          />
                        </div>
                        <p className="text-xs text-cream/60 mt-2">
                          {selected.videoProgress}% complete · You can safely close this window
                        </p>
                      </div>
                    ) : (
                      <div className="text-center px-6 py-10 max-w-lg">
                        <Film size={34} className="mx-auto text-pastel-amber mb-3" />
                        <p className="font-display text-xl text-cream font-semibold">
                          {selected.videoStatus === "failed"
                            ? "The demonstration needs another try"
                            : "Your demonstration is ready to start"}
                        </p>
                        <p className="text-sm text-cream/70 mt-2">
                          Create one eight-second close-up video showing the key hand movement from
                          this lesson.
                        </p>
                        <button
                          onClick={() => {
                            if (selected.videoJobId && selected.videoStatus === "completed")
                              void saveVideo(selected.id, selected.videoJobId);
                            else void startVideo(selected.id, selected.videoPrompt);
                          }}
                          disabled={videoStarting || videoBlocked}
                          className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-accent-amber to-accent-coral text-cream font-semibold text-sm px-5 py-2.5 disabled:opacity-45"
                        >
                          {videoStarting ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : selected.videoStatus === "completed" ? (
                            <Download size={15} />
                          ) : (
                            <Play size={15} />
                          )}
                          {selected.videoStatus === "completed"
                            ? "Retry saving video"
                            : "Create demonstration"}
                        </button>
                      </div>
                    )}
                  </div>
                  {selected.videoError && (
                    <div
                      role="alert"
                      className="px-5 py-3 bg-pastel-rose/35 border-t border-accent-rose/20 text-xs text-accent-rose"
                    >
                      {selected.videoError}
                      {(selected.videoStatus === "failed" ||
                        selected.videoStatus === "completed") &&
                        " Your written lesson and quiz are unaffected."}
                    </div>
                  )}
                  {selected.videoPath && videoUrls[selected.videoPath] && (
                    <div className="px-5 py-3 bg-pastel-sage/20 border-t border-accent-sage/20 flex items-center justify-between gap-3">
                      <p className="text-xs text-accent-sage flex items-center gap-1.5">
                        <CheckCircle2 size={14} /> Saved for replay — no new AI credits needed
                      </p>
                      <a
                        href={videoUrls[selected.videoPath]}
                        download={`${selected.title.replace(/[^a-z0-9]+/gi, "-")}.mp4`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-accent-sage"
                      >
                        <Download size={13} /> Download
                      </a>
                    </div>
                  )}
                </section>

                <div className="grid lg:grid-cols-3 gap-5">
                  <section className="lg:col-span-2 rounded-3xl border border-sand/50 bg-cream/80 p-5 sm:p-6 shadow-card-soft">
                    <div className="flex items-center justify-between gap-3 mb-5">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent-coral">
                          Hands-on practice
                        </p>
                        <h4 className="font-display text-xl font-bold text-deep-earth mt-1">
                          Make it with your own hands
                        </h4>
                      </div>
                      <span className="text-xs font-semibold text-muted-brown">
                        {selected.completedSteps.length}/{selected.steps.length} done
                      </span>
                    </div>
                    <div className="space-y-3">
                      {selected.steps.map((step, index) => {
                        const done = selected.completedSteps.includes(index);
                        return (
                          <div
                            key={`${step.title}-${index}`}
                            className={`rounded-2xl border p-4 transition-colors ${done ? "bg-pastel-sage/35 border-accent-sage/30" : "bg-pastel-butter/30 border-sand/40"}`}
                          >
                            <button
                              onClick={() => toggleStep(index)}
                              className="w-full text-left flex items-start gap-3"
                              aria-pressed={done}
                            >
                              <span
                                className={`mt-0.5 shrink-0 ${done ? "text-accent-sage" : "text-warm-taupe"}`}
                              >
                                {done ? <CheckCircle2 size={20} /> : <Circle size={20} />}
                              </span>
                              <span className="flex-1">
                                <span
                                  className={`block font-semibold text-sm ${done ? "text-accent-sage" : "text-deep-earth"}`}
                                >
                                  {index + 1}. {step.title.replace(/^\s*\d+[.)]\s*/, "")}
                                </span>
                                <span className="block text-sm text-muted-brown leading-relaxed mt-1.5">
                                  {step.instruction}
                                </span>
                                <span className="flex items-start gap-1.5 text-xs text-accent-amber-deep mt-2.5 bg-pastel-amber/35 rounded-xl px-3 py-2">
                                  <Sparkles size={13} className="mt-0.5 shrink-0" /> {step.tip}
                                </span>
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <aside className="rounded-3xl border border-accent-amber/20 bg-gradient-to-br from-pastel-amber/50 to-pastel-coral/30 p-5 shadow-card-soft h-fit">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent-amber to-accent-coral flex items-center justify-center mb-3">
                      <Layers size={18} className="text-cream" />
                    </div>
                    <h4 className="font-display text-lg font-bold text-deep-earth">
                      Your materials
                    </h4>
                    <p className="text-xs text-muted-brown mt-1 mb-4">
                      Gather these before you begin.
                    </p>
                    <ul className="space-y-2.5">
                      {selected.materials.map((material) => (
                        <li
                          key={material}
                          className="flex items-start gap-2 text-sm text-deep-earth"
                        >
                          <Check size={14} className="text-accent-sage mt-0.5 shrink-0" />{" "}
                          {material}
                        </li>
                      ))}
                    </ul>
                  </aside>
                </div>

                <section className="rounded-3xl border border-accent-lavender/25 bg-gradient-to-br from-pastel-lavender/35 via-cream/75 to-pastel-sky/30 p-5 sm:p-6 shadow-card-soft">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent-lavender">
                        Knowledge check
                      </p>
                      <h4 className="font-display text-2xl font-bold text-deep-earth mt-1">
                        Show what you learned
                      </h4>
                      <p className="text-xs text-muted-brown mt-1">
                        Answer all four questions, then check your score and explanations.
                      </p>
                    </div>
                    {quizSubmitted && (
                      <div className="rounded-2xl bg-cream/80 border border-accent-lavender/30 px-4 py-3 text-center">
                        <p className="text-[10px] uppercase tracking-wider text-muted-brown">
                          Your score
                        </p>
                        <p className="font-display text-2xl font-bold text-accent-lavender">
                          {score}/{selected.quiz.length}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    {selected.quiz.map((question, questionIndex) => (
                      <fieldset
                        key={`${question.question}-${questionIndex}`}
                        className="rounded-2xl bg-cream/75 border border-sand/40 p-4 sm:p-5"
                      >
                        <legend className="sr-only">Question {questionIndex + 1}</legend>
                        <p className="font-semibold text-sm text-deep-earth mb-3">
                          {questionIndex + 1}. {question.question}
                        </p>
                        <div className="grid sm:grid-cols-2 gap-2">
                          {question.options.map((option, optionIndex) => {
                            const chosen = answers[questionIndex] === optionIndex;
                            const correct = question.correctIndex === optionIndex;
                            const showCorrect = quizSubmitted && correct;
                            const showWrong = quizSubmitted && chosen && !correct;
                            return (
                              <label
                                key={`${option}-${optionIndex}`}
                                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm cursor-pointer transition-colors ${
                                  showCorrect
                                    ? "bg-pastel-sage/60 border-accent-sage text-deep-earth"
                                    : showWrong
                                      ? "bg-pastel-rose/50 border-accent-rose text-deep-earth"
                                      : chosen
                                        ? "bg-pastel-sky/60 border-accent-sky text-deep-earth"
                                        : "bg-cream/70 border-sand/40 text-muted-brown hover:border-accent-lavender"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`lesson-${selected.id}-question-${questionIndex}`}
                                  checked={chosen}
                                  disabled={quizSubmitted}
                                  onChange={() =>
                                    setAnswers((current) => ({
                                      ...current,
                                      [questionIndex]: optionIndex,
                                    }))
                                  }
                                  className="mt-1 accent-accent-lavender"
                                />
                                <span>{option}</span>
                                {showCorrect && (
                                  <CheckCircle2
                                    size={15}
                                    className="ml-auto mt-0.5 shrink-0 text-accent-sage"
                                  />
                                )}
                              </label>
                            );
                          })}
                        </div>
                        {quizSubmitted && (
                          <p
                            className={`mt-3 rounded-xl px-3 py-2.5 text-xs leading-relaxed ${answers[questionIndex] === question.correctIndex ? "bg-pastel-sage/40 text-accent-sage" : "bg-pastel-amber/40 text-accent-amber-deep"}`}
                          >
                            <strong>
                              {answers[questionIndex] === question.correctIndex
                                ? "Correct. "
                                : "Keep practising. "}
                            </strong>
                            {question.explanation}
                          </p>
                        )}
                      </fieldset>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-5">
                    <p className="text-xs text-muted-brown">
                      {allAnswered
                        ? "All questions answered — ready to check."
                        : `${Object.keys(answers).length}/${selected.quiz.length} answered`}
                    </p>
                    {quizSubmitted ? (
                      <button
                        onClick={() => {
                          setAnswers({});
                          setQuizSubmitted(false);
                        }}
                        className="inline-flex items-center gap-2 rounded-full bg-cream border border-accent-lavender/40 text-accent-lavender font-semibold text-sm px-5 py-2.5"
                      >
                        <RotateCcw size={15} /> Try quiz again
                      </button>
                    ) : (
                      <button
                        onClick={submitQuiz}
                        disabled={!allAnswered}
                        className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-accent-sky to-accent-lavender text-cream font-semibold text-sm px-5 py-2.5 shadow-sticker disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Check my answers <ChevronRight size={15} />
                      </button>
                    )}
                  </div>
                </section>
              </motion.div>
            )}
          </AnimatePresence>

          {!selected && !planLoading && (
            <div className="text-center py-10 text-muted-brown">
              <BookOpenCheck size={30} className="mx-auto mb-3 text-accent-sky" />
              <p className="font-display text-lg text-deep-earth">Your next skill starts here.</p>
              <p className="text-sm mt-1">Choose your artwork or type a topic above to begin.</p>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

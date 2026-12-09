export interface LessonStep {
  title: string;
  instruction: string;
  tip: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LessonPlan {
  title: string;
  summary: string;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  duration: string;
  materials: string[];
  steps: LessonStep[];
  quiz: QuizQuestion[];
  videoPrompt: string;
}

export type LessonVideoStatus = "not_started" | "queued" | "in_progress" | "completed" | "failed";

export interface SavedLesson extends LessonPlan {
  id: string;
  createdAt: string;
  videoJobId?: string;
  videoPath?: string;
  videoStatus: LessonVideoStatus;
  videoProgress: number;
  videoError?: string;
  completedSteps: number[];
  bestScore?: number;
  quizCompleted?: boolean;
}

export function lessonQuizScore(
  lesson: Pick<LessonPlan, "quiz">,
  answers: Record<number, number>,
): number {
  return lesson.quiz.reduce(
    (score, question, index) => score + (answers[index] === question.correctIndex ? 1 : 0),
    0,
  );
}

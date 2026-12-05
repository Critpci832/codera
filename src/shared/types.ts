// Shared types between the Electron main process, the renderer and the tooling scripts.
// Course content lives in /content as YAML and is validated against these shapes.

export type ToolchainLanguage = 'c' | 'cpp' | 'csharp' | 'dart' | 'go' | 'java' | 'kotlin' | 'lua' | 'php' | 'powershell' | 'r' | 'ruby' | 'rust';
export type RuntimeKind = 'python' | 'node' | 'typescript' | 'sqljs' | 'browser' | ToolchainLanguage;
export type LanguageStatus = 'full' | 'early' | 'development';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export type LessonKind =
  | 'lesson' | 'predict' | 'debug' | 'complete' | 'challenge'
  | 'review' | 'quiz' | 'project' | 'assessment';

export interface Language {
  id: string;
  name: string;
  status: LanguageStatus;
  runtime: RuntimeKind | null;
  editor: string;            // CodeMirror language mode id
  color: string;
  abbr: string;              // two/three letter badge text
  tagline: string;
  description: string;
  goodFor: string[];         // matches onboarding goals
  courseId?: string;
  runtimeNote?: string;
  plannedOutline?: { level: Level; title: string; topics: string[] }[];
  plannedRuntime?: string;
}

export type FileMap = Record<string, string>;

export type Check =
  | { type: 'output'; name: string; stdin?: string; expect: string; match?: 'exact' | 'contains' | 'regex' | 'lines-unordered' }
  | { type: 'test'; name: string; code: string; stdin?: string }
  | { type: 'source'; name: string; pattern: string; absent?: boolean; message: string; file?: string }
  | { type: 'query'; name: string; ordered?: boolean; verify?: string }   // SQL: compare with solution result
  | { type: 'dom'; name: string; code: string };                          // HTML: JS assertion run in preview

export interface Exercise {
  prompt: string;
  starter?: string;
  files?: FileMap;           // multi-file starter
  entry?: string;            // entry file name (defaults per runtime)
  checks: Check[];
  hints: string[];
  solution: string | FileMap;
  alternatives?: (string | FileMap)[]; // other correct solutions (used by the content validator)
  wrong?: (string | FileMap)[];        // known-wrong attempts that must fail (validator)
  setup?: string;            // SQL: schema + seed data
}

export interface QuizQuestion {
  q: string;
  code?: string;
  choices: string[];
  answer: number;
  explain: string;
}

export interface ProjectStep {
  title: string;
  instructions: string;
  checks: Check[];
  hints: string[];
  solution: FileMap;
}

export interface Lesson {
  id: string;
  kind: LessonKind;
  title: string;
  objective: string;
  minutes?: number;
  body?: string;             // markdown explanation
  example?: { code: string; caption?: string; stdin?: string };
  terms?: { term: string; meaning: string }[];
  mistakes?: { mistake: string; fix: string }[];
  exercise?: Exercise;
  predict?: { code: string; stdin?: string; explain: string };
  quiz?: QuizQuestion[];
  tasks?: (Exercise & { title: string })[];   // assessments
  project?: { files: FileMap; entry?: string; steps: ProjectStep[]; brief: string; setup?: string };
  passMark?: number;         // quiz/assessment percentage
}

export interface Module {
  id: string;
  title: string;
  level: Level;
  summary: string;
  lessons: Lesson[];
}

export interface Course {
  id: string;
  language: string;
  title: string;
  description: string;
  outcomes: string[];
  modules: Module[];
}

export interface CourseSummary {
  id: string;
  language: string;
  title: string;
  description: string;
  outcomes: string[];
  moduleCount: number;
  lessonCount: number;
  projectCount: number;
  minutes: number;
  modules: { id: string; title: string; level: Level; lessonIds: string[] }[];
}

export interface Catalog {
  languages: Language[];
  courses: CourseSummary[];
}

// ---------- Execution ----------
export interface RunRequest {
  runId: string;
  language: string;
  files: FileMap;
  entry?: string;
}
export interface RunExit {
  runId: string;
  code: number | null;
  signal?: string | null;
  timedOut?: boolean;
  outputLimited?: boolean;
  stopped?: boolean;
  durationMs: number;
  compileError?: boolean;
  friendly?: FriendlyError | null;
}
export interface FriendlyError {
  title: string;
  explanation: string;
  line?: number;
  file?: string;
  suggestion?: string;
}
export interface CheckRequest {
  language: string;
  files: FileMap;
  entry?: string;
  checks: Check[];
}
export interface CheckResult {
  name: string;
  passed: boolean;
  message?: string;
  expected?: string;
  actual?: string;
  error?: string;
  friendly?: FriendlyError | null;
}
export interface CheckReport {
  passed: boolean;
  results: CheckResult[];
  compileError?: string;
  friendly?: FriendlyError | null;
  durationMs: number;
}

// ---------- Runtimes ----------
export interface RuntimeStatus {
  id: string;
  name: string;
  kind: 'bundled' | 'download';
  installed: boolean;
  version: string;
  sizeMB?: number;
  source?: string;
  path?: string;
  supported: boolean;       // is there a build for this OS/arch
}
export interface RuntimeProgress {
  id: string;
  phase: 'connecting' | 'downloading' | 'verifying' | 'extracting' | 'testing' | 'done' | 'error' | 'cancelled' | 'retrying';
  received?: number;
  total?: number;
  bytesPerSec?: number;
  attempt?: number;
  message?: string;
}

// ---------- Persistent state ----------
export interface LessonProgress {
  status: 'started' | 'completed';
  completedAt?: string;
  attempts: number;
  hintsUsed: number;
  solutionViewed?: boolean;
  files?: FileMap;
  stepIndex?: number;
  stepFiles?: FileMap;
  taskIndex?: number;
  taskFiles?: Record<number, FileMap>;
  tasksPassed?: number[];
  quizSubmitted?: boolean;
  quizAnswers?: Record<number, number>;
  score?: number;
  prediction?: string;
  lastOpened?: string;
  rating?: 1 | -1;        // the learner's thumbs up / down for this lesson
  ratingComment?: string;
}
export interface CourseProgress {
  startedAt: string;
  lastLessonId?: string;
  lessons: Record<string, LessonProgress>;
}
export interface Settings {
  theme: 'dark' | 'light';
  editorFontSize: number;
  dailyGoal: number;        // learning tasks per day, 0 = off
  reduceMotion: boolean;
  wordWrap: boolean;
  autocomplete: boolean;
  reviewLength: number;     // questions per review session
  explainAuto: boolean;     // open "Explain my error" automatically after a failed run
  discordPresence?: boolean; // show what you're learning on Discord (default on)
}
export interface Profile {
  onboarded: boolean;
  name?: string;
  experience?: 'beginner' | 'some' | 'experienced';
  goal?: string;            // first chosen goal (kept for older saves)
  goals?: string[];
  recommendedCourse?: string;
  recommendedLesson?: string;
}
export interface AppState {
  version: 1;
  profile: Profile;
  settings: Settings;
  courses: Record<string, CourseProgress>;
  activity: Record<string, number>;           // yyyy-mm-dd -> tasks completed
  achievements: Record<string, string>;       // id -> date unlocked
  lastCourseId?: string;
  playground: Record<string, FileMap>;
  certificates: Record<string, Certificate>;  // courseId -> certificate
  xp?: number;              // last worked-out XP total (for the admin dashboard; the app recalculates it)
  review: ReviewState;
}

export interface Certificate {
  id: string;               // e.g. CDR-7F3A-91C2
  courseId: string;
  name: string;
  issuedAt: string;
}

/** Spaced repetition: each card moves up a box when answered correctly and back to box 1 when missed. */
export interface ReviewCard { box: number; due: string; seen: number; correct: number; last?: string }
export interface ReviewState {
  cards: Record<string, ReviewCard>;          // card key -> schedule
  sessions: number;
  answered: number;
  correct: number;
  lastSession?: string;
}

export const DEFAULT_STATE: AppState = {
  version: 1,
  profile: { onboarded: false },
  settings: { theme: 'dark', editorFontSize: 14, dailyGoal: 3, reduceMotion: false, wordWrap: false, autocomplete: true, reviewLength: 10, explainAuto: false },
  courses: {},
  activity: {},
  achievements: {},
  playground: {},
  certificates: {},
  review: { cards: {}, sessions: 0, answered: 0, correct: 0 },
};

export const DEFAULT_ENTRY: Record<RuntimeKind, string> = {
  python: 'main.py',
  node: 'main.js',
  typescript: 'main.ts',
  sqljs: 'query.sql',
  browser: 'index.html',
  c: 'main.c', cpp: 'main.cpp', csharp: 'Program.cs', dart: 'main.dart', go: 'main.go', java: 'Main.java',
  kotlin: 'main.kt', lua: 'main.lua', php: 'main.php', powershell: 'main.ps1', r: 'main.R', ruby: 'main.rb', rust: 'main.rs',
};

/** Downloadable runtime each toolchain language needs (dependencies such as Kotlin → JDK are installed automatically). */
export const LANGUAGE_RUNTIME: Partial<Record<RuntimeKind, string>> = {
  python: 'python', c: 'zig', cpp: 'zig', csharp: 'dotnet', dart: 'dart', go: 'go', java: 'jdk', kotlin: 'kotlin',
  php: 'php', powershell: 'pwsh', r: 'r', ruby: 'ruby', rust: 'rust',
};

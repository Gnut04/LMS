import type { QuizQuestionItem } from '@/services/quiz.service';

export interface DraftLesson {
  _id: string;
  title: string;
  type: 'video' | 'article' | 'document' | 'text' | 'quiz';
  content?: {
    videoUrl?: string;
    videoDuration?: number;
    text?: string;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    duration?: number;
    videoProvider?: 'upload' | 'youtube';
  };
  isPreview?: boolean;
  quizQuestions?: QuizQuestionItem[];
  quizPassingScore?: number;
  isNew?: boolean;
  isModified?: boolean;
}

export interface DraftSection {
  _id: string;
  title: string;
  lessons: DraftLesson[];
  isNew?: boolean;
  isModified?: boolean;
}

export interface EditorConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'danger' | 'warning' | 'primary';
  onConfirm: () => void;
}

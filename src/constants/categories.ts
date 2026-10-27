import { CategoryColors } from '@/constants/theme';
import type { TaskCategory } from '@/types';

export type CategoryMeta = {
  value: TaskCategory;
  label: string;
  color: string;
};

/**
 * The single source of truth for category labels and colours. The list is
 * mirrored on the server, which is what stops the model inventing new ones.
 */
export const CATEGORIES: CategoryMeta[] = [
  { value: 'work', label: 'Work', color: CategoryColors.work },
  { value: 'family', label: 'Family', color: CategoryColors.family },
  { value: 'friends', label: 'Friends', color: CategoryColors.friends },
  { value: 'health', label: 'Health', color: CategoryColors.health },
  { value: 'money', label: 'Money', color: CategoryColors.money },
  { value: 'home', label: 'Home', color: CategoryColors.home },
  { value: 'study', label: 'Study', color: CategoryColors.study },
  { value: 'travel', label: 'Travel', color: CategoryColors.travel },
  { value: 'other', label: 'Other', color: CategoryColors.other },
];

const BY_VALUE = new Map<TaskCategory, CategoryMeta>(CATEGORIES.map((meta) => [meta.value, meta]));

export function categoryMeta(value: TaskCategory): CategoryMeta {
  return BY_VALUE.get(value) ?? BY_VALUE.get('other')!;
}

export function isTaskCategory(value: unknown): value is TaskCategory {
  return typeof value === 'string' && BY_VALUE.has(value as TaskCategory);
}

export function toTaskCategory(value: unknown): TaskCategory {
  return isTaskCategory(value) ? value : 'other';
}

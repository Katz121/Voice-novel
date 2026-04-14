/**
 * เก็บนิยายที่เรียบเรียงแล้วใน localStorage
 * ป้องกันเสียของเมื่อปิดหน้าเว็บ
 */

export interface SavedNovel {
  id: string;
  title: string;
  chapters: { title: string; content: string }[];
  totalChars: number;
  savedAt: string;
}

const STORAGE_KEY = 'voicenovel-saved-novels';
const MAX_NOVELS = 10;

export function getSavedNovels(): SavedNovel[] {
  if (typeof window === 'undefined') return [];
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

export function saveNovel(
  title: string,
  chapters: { title: string; content: string }[],
): SavedNovel {
  const novels = getSavedNovels();

  const novel: SavedNovel = {
    id: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
    title,
    chapters,
    totalChars: chapters.reduce((sum, ch) => sum + ch.content.length, 0),
    savedAt: new Date().toLocaleString('th-TH'),
  };

  // ถ้ามีชื่อเดียวกัน ให้ overwrite
  const existingIdx = novels.findIndex(n => n.title === title);
  if (existingIdx >= 0) {
    novels[existingIdx] = novel;
  } else {
    novels.unshift(novel);
  }

  // จำกัดจำนวน
  if (novels.length > MAX_NOVELS) novels.splice(MAX_NOVELS);

  localStorage.setItem(STORAGE_KEY, JSON.stringify(novels));
  return novel;
}

export function loadNovel(id: string): SavedNovel | null {
  return getSavedNovels().find(n => n.id === id) || null;
}

export function deleteNovel(id: string) {
  const novels = getSavedNovels().filter(n => n.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(novels));
}

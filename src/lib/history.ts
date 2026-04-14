export interface HistoryItem {
  id: string;
  title: string;
  format: 'mp3' | 'mp4';
  blobUrl: string;
  sizeMB: string;
  createdAt: string;
}

const STORAGE_KEY = 'voicenovel-history';
const MAX_ITEMS = 20;

export function getHistory(): HistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

export function addHistory(item: Omit<HistoryItem, 'id' | 'createdAt'>): HistoryItem {
  const history = getHistory();
  const newItem: HistoryItem = {
    ...item,
    id: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
    createdAt: new Date().toLocaleString('th-TH'),
  };
  history.unshift(newItem);
  // จำกัดจำนวน (เก็บ URL blob ไม่เก็บ data จริง)
  if (history.length > MAX_ITEMS) {
    history.splice(MAX_ITEMS);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  return newItem;
}

export function removeHistory(id: string) {
  const history = getHistory().filter(h => h.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
}

export function clearHistory() {
  localStorage.removeItem(STORAGE_KEY);
}

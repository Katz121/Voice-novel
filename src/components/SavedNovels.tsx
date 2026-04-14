'use client';

import { useState, useEffect } from 'react';
import { getSavedNovels, deleteNovel, type SavedNovel } from '@/lib/novel-storage';

interface SavedNovelsProps {
  onLoad: (chapters: { title: string; content: string }[], novelTitle: string) => void;
}

export default function SavedNovels({ onLoad }: SavedNovelsProps) {
  const [novels, setNovels] = useState<SavedNovel[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setNovels(getSavedNovels());
    const handler = () => setNovels(getSavedNovels());
    window.addEventListener('novels-updated', handler);
    return () => window.removeEventListener('novels-updated', handler);
  }, []);

  if (novels.length === 0) return null;

  return (
    <div className="w-full">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-4 bg-white border border-gray-200 rounded-xl
                   hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg className="h-5 w-5 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
          </svg>
          <span className="text-sm font-medium text-gray-700">
            นิยายที่บันทึกไว้ ({novels.length})
          </span>
        </div>
        <svg className={`h-4 w-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="mt-2 space-y-2">
          {novels.map((novel) => (
            <div key={novel.id}
              className="flex items-center justify-between p-3 bg-white border border-gray-200 rounded-lg">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{novel.title}</p>
                <p className="text-xs text-gray-400">
                  {novel.chapters.length} บท | {novel.totalChars.toLocaleString()} ตัวอักษร | {novel.savedAt}
                </p>
              </div>
              <div className="flex items-center gap-1 ml-3">
                <button
                  onClick={() => onLoad(novel.chapters, novel.title)}
                  className="px-3 py-1.5 bg-indigo-100 text-indigo-700 text-xs font-medium rounded-lg
                             hover:bg-indigo-200 transition-colors"
                >
                  เปิด
                </button>
                <button
                  onClick={() => {
                    if (confirm(`ลบ "${novel.title}"?`)) {
                      deleteNovel(novel.id);
                      setNovels(getSavedNovels());
                    }
                  }}
                  className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

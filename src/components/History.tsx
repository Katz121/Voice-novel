'use client';

import { useState, useEffect } from 'react';
import { getHistory, removeHistory, clearHistory, type HistoryItem } from '@/lib/history';

export default function History() {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setItems(getHistory());
  }, []);

  // refresh เมื่อมี event จาก AudioPlayer
  useEffect(() => {
    const handler = () => setItems(getHistory());
    window.addEventListener('history-updated', handler);
    return () => window.removeEventListener('history-updated', handler);
  }, []);

  const handleDownload = (item: HistoryItem) => {
    const a = document.createElement('a');
    a.href = item.blobUrl;
    a.download = `${item.title}.${item.format}`;
    a.click();
  };

  const handleRemove = (id: string) => {
    removeHistory(id);
    setItems(getHistory());
  };

  const handleClear = () => {
    if (confirm('ลบประวัติทั้งหมด?')) {
      clearHistory();
      setItems([]);
    }
  };

  if (items.length === 0 && !isOpen) return null;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-5">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between"
      >
        <h2 className="font-semibold text-stone-800 flex items-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          ประวัติ ({items.length})
        </h2>
        <svg className={`h-4 w-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="mt-3 space-y-2">
          {items.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-4">ยังไม่มีประวัติ</p>
          ) : (
            <>
              {items.map((item) => (
                <div key={item.id}
                  className="flex items-center justify-between p-2.5 bg-gray-50 rounded-lg text-sm">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase
                        ${item.format === 'mp4'
                          ? 'bg-purple-100 text-purple-600'
                          : 'bg-indigo-100 text-indigo-600'}`}>
                        {item.format}
                      </span>
                      <span className="truncate text-gray-700">{item.title}</span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{item.createdAt} - {item.sizeMB} MB</p>
                  </div>
                  <div className="flex items-center gap-1 ml-2">
                    <button
                      onClick={() => handleDownload(item)}
                      className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                      title="ดาวน์โหลด"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                      </svg>
                    </button>
                    <button
                      onClick={() => handleRemove(item.id)}
                      className="p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500 rounded-lg transition-colors"
                      title="ลบ"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
              <button
                onClick={handleClear}
                className="w-full text-xs text-gray-400 hover:text-red-500 py-1 transition-colors"
              >
                ลบประวัติทั้งหมด
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

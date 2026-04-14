'use client';

import { useState, useEffect } from 'react';
import { addHistory } from '@/lib/history';
import { getSettings } from '@/lib/settings';

interface Chapter {
  title: string;
  content: string;
}

interface BatchTTSProps {
  chapters: Chapter[];
}

function autoDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

async function readSSE(res: Response, onEvent: (ev: Record<string, unknown>) => void) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('No stream');
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const d = line.replace(/^data: /, '').trim();
      if (!d) continue;
      try { onEvent(JSON.parse(d)); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
    }
  }
}

export default function BatchTTS({ chapters }: BatchTTSProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [isRunning, setIsRunning] = useState(false);
  const [currentChapter, setCurrentChapter] = useState('');
  const [overallProgress, setOverallProgress] = useState(0);
  const [results, setResults] = useState<{ idx: number; title: string; url: string; sizeMB: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isRunning) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [isRunning]);

  const toggleSelect = (idx: number) => {
    const s = new Set(selected);
    s.has(idx) ? s.delete(idx) : s.add(idx);
    setSelected(s);
  };

  const selectAll = () => {
    if (selected.size === chapters.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(chapters.map((_, i) => i)));
    }
  };

  const handleBatch = async () => {
    if (selected.size === 0) return;
    setIsRunning(true);
    setError(null);
    setResults([]);

    const indices = Array.from(selected).sort();
    const settings = getSettings();

    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      const ch = chapters[idx];
      setCurrentChapter(`${ch.title} (${i + 1}/${indices.length})`);
      setOverallProgress(Math.round((i / indices.length) * 100));

      try {
        const res = await fetch('/api/generate-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: ch.content,
            stream: true,
            voice: settings.voice,
            chunkSize: settings.chunkSize,
          }),
        });

        if (!res.ok) throw new Error(`Failed: ${ch.title}`);

        await readSSE(res, (event) => {
          if (event.step === 'error') throw new Error(event.message as string);
          if (event.step === 'done') {
            const url = event.downloadUrl as string;
            const sizeMB = event.sizeMB as string;
            setResults(prev => [...prev, { idx, title: ch.title, url, sizeMB }]);
            addHistory({ title: ch.title, format: 'mp3', blobUrl: url, sizeMB });
            window.dispatchEvent(new Event('history-updated'));
            autoDownload(url, `${ch.title}.mp3`);
          }
        });
      } catch (err) {
        setError(`${ch.title}: ${err instanceof Error ? err.message : 'เกิดข้อผิดพลาด'}`);
        // ทำต่อบทถัดไป ไม่หยุด
      }
    }

    setOverallProgress(100);
    setCurrentChapter('เสร็จสิ้น!');
    setIsRunning(false);
  };

  if (chapters.length <= 1) return null;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-5">
      <button onClick={() => setIsOpen(!isOpen)} className="w-full flex items-center justify-between">
        <h2 className="font-semibold text-stone-800 flex items-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
          </svg>
          สร้างเสียงหลายบท
        </h2>
        <svg className={`h-4 w-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="mt-4 space-y-3">
          {/* Select all */}
          <button onClick={selectAll}
            className="text-xs text-indigo-600 hover:text-indigo-700">
            {selected.size === chapters.length ? 'ยกเลิกทั้งหมด' : `เลือกทั้งหมด (${chapters.length} บท)`}
          </button>

          {/* Chapter list */}
          <div className="space-y-1 max-h-48 overflow-y-auto">
            {chapters.map((ch, i) => (
              <label key={i}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors
                  ${selected.has(i) ? 'bg-indigo-50 text-indigo-700' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`}>
                <input type="checkbox" checked={selected.has(i)}
                  onChange={() => toggleSelect(i)} disabled={isRunning}
                  className="accent-indigo-600" />
                <span className="truncate flex-1">{ch.title}</span>
                <span className="text-[10px] text-gray-400">{ch.content.length.toLocaleString()}</span>
              </label>
            ))}
          </div>

          {/* Progress */}
          {isRunning && (
            <div className="space-y-1.5">
              <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
                <div className="h-full bg-indigo-500 rounded-full transition-all duration-500"
                  style={{ width: `${overallProgress}%` }} />
              </div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-gray-500">{currentChapter}</p>
                <p className="text-xs font-semibold text-indigo-600">{overallProgress}%</p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs">{error}</div>
          )}

          {/* Results */}
          {results.length > 0 && (
            <div className="space-y-1">
              {results.map((r) => (
                <div key={r.idx} className="flex items-center justify-between px-3 py-1.5 bg-green-50 rounded-lg text-xs">
                  <span className="text-green-700">{r.title}</span>
                  <button onClick={() => autoDownload(r.url, `${r.title}.mp3`)}
                    className="text-green-600 hover:text-green-800 font-medium">
                    {r.sizeMB}MB ↓
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Start button */}
          <button onClick={handleBatch}
            disabled={isRunning || selected.size === 0}
            className="w-full px-4 py-2.5 bg-indigo-600 text-white rounded-xl font-medium text-sm
                       hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
            {isRunning ? (
              <span className="flex items-center justify-center gap-2">
                <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                กำลังสร้าง...
              </span>
            ) : (
              `สร้างเสียง ${selected.size} บท`
            )}
          </button>
        </div>
      )}
    </div>
  );
}

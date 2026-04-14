'use client';

import { useState } from 'react';
import { saveNovel } from '@/lib/novel-storage';
import { getSettings } from '@/lib/settings';

interface Chapter {
  title: string;
  content: string;
}

interface TextEditorProps {
  novelTitle?: string;
  chapters: Chapter[];
  onChaptersChange: (chapters: Chapter[]) => void;
  selectedChapter: number;
  onSelectChapter: (index: number) => void;
}

export default function TextEditor({
  novelTitle,
  chapters,
  onChaptersChange,
  selectedChapter,
  onSelectChapter,
}: TextEditorProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleanProgress, setCleanProgress] = useState({ message: '', percent: 0 });
  const [saved, setSaved] = useState(false);
  const [isGenImages, setIsGenImages] = useState(false);
  const [imageProgress, setImageProgress] = useState({ message: '', percent: 0 });
  const [generatedImages, setGeneratedImages] = useState<{ downloadUrl: string; mimeType: string }[]>([]);

  const currentChapter = chapters[selectedChapter];
  const charCount = currentChapter?.content.length || 0;

  const handleContentChange = (newContent: string) => {
    const updated = [...chapters];
    updated[selectedChapter] = { ...updated[selectedChapter], content: newContent };
    onChaptersChange(updated);
  };

  const handleAiClean = async () => {
    const text = currentChapter?.content;
    if (!text?.trim()) return;

    setIsCleaning(true);
    setCleanProgress({ message: 'กำลังส่งข้อความให้ AI จัดเรียง...', percent: 10 });

    try {
      const res = await fetch('/api/ai-clean', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'AI clean failed');
      }

      // อ่าน SSE stream
      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response stream');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const dataLine = line.replace(/^data: /, '').trim();
          if (!dataLine) continue;

          try {
            const event = JSON.parse(dataLine);

            if (event.step === 'ai') {
              const percent = 10 + Math.round((event.percent / 100) * 80);
              setCleanProgress({ message: event.message, percent });
            } else if (event.step === 'done') {
              setCleanProgress({ message: 'เสร็จสิ้น!', percent: 100 });
              handleContentChange(event.result);
            } else if (event.step === 'error') {
              throw new Error(event.message);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsCleaning(false);
      setCleanProgress({ message: '', percent: 0 });
    }
  };

  const handleGenImages = async () => {
    const text = currentChapter?.content;
    if (!text?.trim()) return;

    setIsGenImages(true);
    setGeneratedImages([]);
    setImageProgress({ message: 'กำลังสร้างภาพ...', percent: 5 });

    try {
      const res = await fetch('/api/generate-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, count: getSettings().imageCount }),
      });

      if (!res.ok) throw new Error('Failed to generate images');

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
          try {
            const ev = JSON.parse(d);
            if (ev.step === 'generating') {
              setImageProgress({ message: ev.message, percent: ev.percent });
            } else if (ev.step === 'done') {
              setGeneratedImages(ev.images);
              setImageProgress({ message: '', percent: 100 });
            } else if (ev.step === 'error') {
              throw new Error(ev.message);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsGenImages(false);
    }
  };

  const downloadImage = (img: { downloadUrl: string; mimeType: string }, index: number) => {
    const ext = img.mimeType.includes('png') ? 'png' : 'jpg';
    const a = document.createElement('a');
    a.href = img.downloadUrl;
    a.download = `${currentChapter?.title || 'novel'}-img${index + 1}.${ext}`;
    a.click();
  };

  return (
    <div className="flex flex-col h-full">
      {/* Chapter tabs */}
      {chapters.length > 1 && (
        <div className="flex gap-1 overflow-x-auto pb-2 mb-3 border-b border-gray-200">
          {chapters.map((ch, i) => (
            <button
              key={i}
              onClick={() => onSelectChapter(i)}
              className={`px-3 py-1.5 text-sm rounded-lg whitespace-nowrap transition-colors
                ${i === selectedChapter
                  ? 'bg-indigo-100 text-indigo-700 font-medium'
                  : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              {ch.title}
            </button>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="text-sm text-gray-500">
          {charCount.toLocaleString()} ตัวอักษร
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const title = novelTitle || chapters[0]?.title || 'นิยาย';
              saveNovel(title, chapters);
              setSaved(true);
              window.dispatchEvent(new Event('novels-updated'));
              setTimeout(() => setSaved(false), 2000);
            }}
            disabled={isCleaning || !chapters.some(ch => ch.content.trim())}
            className={`px-3 py-1 text-sm rounded-lg transition-colors flex items-center gap-1.5
                       disabled:opacity-50 disabled:cursor-not-allowed
                       ${saved ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'}`}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d={saved ? "M5 13l4 4L19 7" : "M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4"} />
            </svg>
            {saved ? 'บันทึกแล้ว!' : 'บันทึก'}
          </button>
          <button
            onClick={handleGenImages}
            disabled={isGenImages || isCleaning || !currentChapter?.content?.trim()}
            className="px-3 py-1 text-sm rounded-lg transition-colors flex items-center gap-1.5
                       bg-teal-100 text-teal-700 hover:bg-teal-200
                       disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenImages ? (
              <>
                <span className="animate-spin h-3.5 w-3.5 border-2 border-teal-500 border-t-transparent rounded-full" />
                กำลังเจน...
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                เจนภาพ
              </>
            )}
          </button>
          <button
            onClick={handleAiClean}
            disabled={isCleaning || !currentChapter?.content?.trim()}
            className="px-3 py-1 text-sm rounded-lg transition-colors flex items-center gap-1.5
                       bg-purple-100 text-purple-700 hover:bg-purple-200
                       disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCleaning ? (
              <>
                <span className="animate-spin h-3.5 w-3.5 border-2 border-purple-500 border-t-transparent rounded-full" />
                AI กำลังจัดเรียง...
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                AI จัดเรียง
              </>
            )}
          </button>
          <button
            onClick={() => setIsEditing(!isEditing)}
            disabled={isCleaning}
            className={`px-3 py-1 text-sm rounded-lg transition-colors
              ${isEditing
                ? 'bg-green-100 text-green-700'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }
              disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {isEditing ? 'ดูตัวอย่าง' : 'แก้ไข'}
          </button>
        </div>
      </div>

      {/* AI Clean progress bar */}
      {isCleaning && (
        <div className="mb-3 space-y-1.5">
          <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
            <div
              className="h-full bg-purple-500 rounded-full transition-all duration-500 ease-out"
              style={{ width: `${cleanProgress.percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-500">{cleanProgress.message}</p>
            <p className="text-xs font-medium text-purple-600">{cleanProgress.percent}%</p>
          </div>
        </div>
      )}

      {/* Image generation progress */}
      {isGenImages && (
        <div className="mb-3 space-y-1.5">
          <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
            <div className="h-full bg-teal-500 rounded-full transition-all duration-500"
              style={{ width: `${imageProgress.percent}%` }} />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-500">{imageProgress.message}</p>
            <p className="text-xs font-medium text-teal-600">{imageProgress.percent}%</p>
          </div>
        </div>
      )}

      {/* Generated images preview */}
      {generatedImages.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-gray-600">ภาพที่สร้าง ({generatedImages.length} ภาพ)</p>
            <button onClick={() => setGeneratedImages([])}
              className="text-xs text-gray-400 hover:text-red-500">ปิด</button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {generatedImages.map((img, i) => (
              <div key={i} className="relative group">
                <img
                  src={img.downloadUrl}
                  alt={`Generated ${i + 1}`}
                  className="w-full aspect-video object-cover rounded-lg border border-gray-200"
                />
                <button
                  onClick={() => downloadImage(img, i)}
                  className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0
                             group-hover:opacity-100 transition-opacity rounded-lg"
                >
                  <span className="text-white text-xs font-medium flex items-center gap-1">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    ดาวน์โหลด
                  </span>
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={() => generatedImages.forEach((img, i) => downloadImage(img, i))}
            className="w-full px-3 py-1.5 bg-teal-100 text-teal-700 text-xs rounded-lg
                       hover:bg-teal-200 transition-colors"
          >
            ดาวน์โหลดทั้งหมด
          </button>
        </div>
      )}

      {/* Content */}
      {isEditing ? (
        <textarea
          value={currentChapter?.content || ''}
          onChange={(e) => handleContentChange(e.target.value)}
          disabled={isCleaning}
          className="flex-1 w-full p-4 border border-gray-300 rounded-xl text-sm leading-relaxed
                     resize-none focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-300
                     disabled:opacity-50"
          placeholder="วางข้อความนิยายที่นี่..."
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-4 bg-amber-50 border border-amber-200 rounded-xl">
          <div className="prose prose-sm max-w-none text-gray-800 leading-relaxed whitespace-pre-wrap">
            {currentChapter?.content || 'ยังไม่มีข้อความ — กดปุ่ม "แก้ไข" เพื่อวางข้อความ'}
          </div>
        </div>
      )}
    </div>
  );
}
